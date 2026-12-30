const express = require('express');
const request = require('supertest');
const { format, redactText } = require('../utils/redact');

describe('what is written to the log', () => {
  it('hides email addresses, tokens and passwords', () => {
    const line = redactText(
      'ana.b+x@mail.example.com ghp_abcdefghijklmnop1234 Bearer abc.def-ghi_jkl eyJhbGciOi.eyJ1aWQi.c2ln ' +
        'mongodb+srv://zync:s3cret@cluster0.mongodb.net/x https://zync.app/cb?code=42abc&state=xyz&page=2'
    );
    for (const secret of ['ana', 'example.com', 'ghp_', 'abc.def', 'eyJ', 's3cret', '42abc', 'xyz']) {
      expect(line).not.toContain(secret);
    }
    expect(line).toContain('cluster0.mongodb.net/x');
    expect(line).toContain('page=2');
  });

  it('keeps the packages and places of a stack readable', () => {
    const place = 'at f (/app/node_modules/@sentry/node@11.2.0/index.js:10:5)';
    expect(redactText(place)).toBe(place);
  });

  it('describes a failed request without the request', () => {
    const error = Object.assign(new Error('Request failed with status code 403'), {
      name: 'AxiosError',
      code: 'ERR_BAD_REQUEST',
      config: { headers: { Authorization: 'Bearer top-secret-token' }, data: 'what somebody wrote' },
      response: { status: 403, data: { message: 'Resource not accessible' }, config: {} },
      cause: new Error('for ana@example.com'),
    });
    const line = format(['GitHub failed:', error]);
    expect(line).toMatch(/^GitHub failed: AxiosError: Request failed .*code ERR_BAD_REQUEST, status 403.*Resource not accessible/);
    expect(line).toContain('logs_and_reports.test.js');
    expect(line).toContain('caused by Error: for [email]');
    expect(line).not.toMatch(/top-secret|somebody wrote/);
  });

  it('hides what people wrote when the database refuses it', () => {
    expect(redactText('text: Path `text` (`my private\nmessage`) is longer than 10')).not.toContain('private');
    expect(redactText('E11000 duplicate key error dup key: { name: "Secret plan" }')).not.toContain('Secret plan');
    expect(redactText('Cast to ObjectId failed for value "Secret plan" (type string) at path "_id"')).not.toContain('Secret plan');
  });

  it('hides the private parts of an object, however deep, and survives a circle', () => {
    const user = { uid: 'u1', email: 'a@b.co', github: { accessToken: 'abc', login: 'ana' } };
    user.self = user;
    const line = format([user, ['x@y.zz'], null, undefined, 7]);
    expect(line).toContain("uid: 'u1'");
    expect(line).toContain("login: 'ana'");
    expect(line).not.toMatch(/a@b\.co|abc|x@y/);
  });

  it('keeps one entry on one line, so nobody can write a false one', () => {
    expect(format(['name\nERROR [x] fake\u001b[31m'])).toBe('name ERROR [x] fake[31m');
  });
});

describe('the logger', () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
    jest.restoreAllMocks();
    jest.resetModules();
  });

  const load = (level) => {
    const lines = [];
    for (const name of ['log', 'warn', 'error']) jest.spyOn(console, name).mockImplementation((line) => lines.push(line));
    process.env.NODE_ENV = 'production';
    if (level) process.env.LOG_LEVEL = level;
    let logger;
    jest.isolateModules(() => (logger = require('../utils/logger')));
    return { logger, lines };
  };

  it('writes what LOG_LEVEL asks for', () => {
    const usual = load();
    usual.logger.debug('a');
    usual.logger.info('b');
    expect(usual.lines).toEqual(['INFO b']);
    const quiet = load('warn');
    quiet.logger.info('c');
    quiet.logger.warn('d');
    expect(quiet.lines).toEqual(['WARN d']);
  });

  it('marks the lines of one request with the id in its answer', async () => {
    const { logger, lines } = load();
    const app = express().use(logger.requestContext);
    app.get('/notes/:id', async (req, res) => {
      await new Promise(setImmediate);
      logger.warn('slow');
      res.end();
    });
    const answer = await request(app).get('/notes/5?token=abc');
    expect(lines).toEqual([`WARN [${answer.headers['x-request-id']} GET /notes/5] slow`]);
  });
});

describe('error reports', () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
    jest.restoreAllMocks();
    jest.resetModules();
  });

  const load = (dsn) => {
    if (dsn) process.env.SENTRY_DSN = dsn;
    else delete process.env.SENTRY_DSN;
    const sent = [];
    let reports;
    jest.isolateModules(() => (reports = require('../utils/errorReports')));
    jest.spyOn(global, 'fetch').mockImplementation(async (url, { body }) => {
      sent.push({ url, event: JSON.parse(String(body).split('\n')[2]) });
      return new Response('{}');
    });
    const on = reports.start();
    return { ...reports, on, sent };
  };

  it('are off without a key', () => {
    const { on, report } = load();
    expect(on).toBe(false);
    expect(() => report([new Error('x')])).not.toThrow();
  });

  it('send an error once, without private data', async () => {
    const { on, report, flush, sent } = load('https://key@o1.ingest.sentry.io/2');
    expect(on).toBe(true);
    const error = new Error('No access for ana@example.com');
    const asked = { id: 'r1', method: 'POST', path: '/api/notes/5' };
    report(['Saving note 65f0c1aa65f0c1aa failed:', error], asked);
    report(['Saving note 75f0c1aa65f0c1ab failed:', error], asked);
    report(['Bob <bob@example.com> has no', 'mail account'], asked);
    await flush();
    expect(sent).toHaveLength(2);
    expect(sent[0].url).toContain('https://o1.ingest.sentry.io/api/2/envelope/');
    const [first, second] = sent.map(({ event }) => event);
    const [exception] = first.exception.values;
    expect(exception.value).toBe('No access for [email]');
    expect(exception.stacktrace.frames.at(-1).filename).toContain('logs_and_reports.test.js');
    expect(first).toMatchObject({ extra: { path: '/api/notes/5' }, tags: { request: 'r1' }, level: 'error' });
    expect(second.message).toBe('Bob <[email]> has no mail account');
    expect(JSON.stringify(sent)).not.toContain('example.com');
  });
});
