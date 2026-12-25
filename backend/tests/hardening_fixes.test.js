/**
 * Regression tests for the production-hardening fixes:
 *  - PUT /api/users/:uid only accepts allow-listed profile fields
 *  - security PIN: format validation + lockout after repeated wrong guesses
 *  - public support / beta-signup forms: validation, escaping, header safety
 *  - malformed JSON -> 400, not 500
 *  - LinkedIn OAuth state (CSRF) check
 */
const request = require('supertest');
const express = require('express');

// firebase-admin pulls in ESM-only deps (jose) that can't be require()d under the
// --experimental-vm-modules runner used by `npm test`, so mock it (as the socket
// tests do). linkedinRoutes only needs getAuth() at call time.
jest.mock('firebase-admin/auth', () => ({ getAuth: () => ({}) }));
jest.mock('firebase-admin/app', () => ({ getApps: () => [{}], initializeApp: jest.fn() }));

jest.mock('../models/User', () => ({
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
  updateOne: jest.fn(() => Promise.resolve({})),
  deleteOne: jest.fn(() => Promise.resolve({})),
  create: jest.fn(),
}));
jest.mock('../models/Team', () => ({ findById: jest.fn(), find: jest.fn(() => Promise.resolve([])) }));
jest.mock('../models/Project', () => ({ find: jest.fn(() => Promise.resolve([])) }));
jest.mock('../middleware/authMiddleware', () =>
  jest.fn((req, res, next) => {
    const h = req.headers.authorization;
    if (h && h.startsWith('Bearer ') && h.split(' ')[1]) {
      req.user = { uid: h.split(' ')[1], email: 'a@test.com' };
      return next();
    }
    return res.status(401).json({ message: 'Unauthorized' });
  })
);
jest.mock('../utils/encryption', () => ({ encrypt: (v) => v, decrypt: (v) => v }));
jest.mock('../utils/regexUtils', () => ({ escapeRegExp: (v) => v }));
jest.mock('../services/mailer', () => {
  const sendZyncEmail = jest.fn(() => Promise.resolve({}));
  const sendToAny = async (people, ...mail) => (await Promise.all(people.map((to) => sendZyncEmail(to, ...mail)))).some(Boolean);
  return { listOf: () => [], sendToAny, sendZyncEmail, supportAddresses: () => ['help@x.com'] };
});
jest.mock('../services/sheetLogger', () => ({ appendRow: jest.fn(() => Promise.resolve()) }));
jest.mock('../utils/normalize', () => ({ normalizeDoc: (d) => d, normalizeDocs: (d) => d }));
jest.mock('../utils/emailTemplates', () => ({
  getNewUserRegistrationTemplate: jest.fn(() => ''),
  getPhoneVerificationEmailHtml: jest.fn(() => ''),
  getChatRequestEmailHtml: jest.fn(() => ''),
  getAccountDeletionCodeEmailHtml: jest.fn(() => ''),
  getSupportNotificationTemplate: jest.fn(() => '<html></html>'),
}));
jest.mock('../services/cloudinaryService', () => ({ deleteCloudinaryAsset: jest.fn(() => Promise.resolve()) }));
jest.mock('../services/geoService', () => ({ resolveIp: jest.fn(() => Promise.resolve(null)) }));

const bcrypt = require('bcryptjs');
const User = jest.requireMock('../models/User');
const { sendZyncEmail } = jest.requireMock('../services/mailer');
const errorHandler = require('../middleware/errorHandler');

const buildApp = () => {
  const app = express();
  app.use(express.json());
  app.use('/api/users', require('../routes/userRoutes'));
  app.use('/api/support', require('../routes/supportRoutes'));
  app.use('/api/collaborator', require('../routes/collaboratorRoutes'));
  app.use('/api/linkedin', require('../routes/linkedinRoutes'));
  app.use(errorHandler);
  return app;
};
const app = buildApp();
const AUTH = { Authorization: 'Bearer alice' };

beforeEach(() => jest.clearAllMocks());

describe('PUT /api/users/:uid allow-list', () => {
  test('protected fields are never written', async () => {
    User.findOneAndUpdate.mockResolvedValue({ uid: 'alice' });
    const res = await request(app).put('/api/users/alice').set(AUTH).send({
      displayName: 'Alice',
      isPhoneVerified: true,
      securityPin: 'hacked',
      role: 'admin',
      connections: ['x'],
      githubIntegration: { accessToken: 'z' },
      'githubIntegration.accessToken': 'z',
    });
    expect(res.status).toBe(200);
    const [, update] = User.findOneAndUpdate.mock.calls[0];
    expect(Object.keys(update.$set)).toEqual(['displayName']);
  });

  test('rejects non-string values and oversized values', async () => {
    let res = await request(app).put('/api/users/alice').set(AUTH).send({ displayName: { $ne: 1 } });
    expect(res.status).toBe(400);
    res = await request(app).put('/api/users/alice').set(AUTH).send({ displayName: 'x'.repeat(501) });
    expect(res.status).toBe(400);
    expect(User.findOneAndUpdate).not.toHaveBeenCalled();
  });

  test('body with only protected fields -> 400', async () => {
    const res = await request(app).put('/api/users/alice').set(AUTH).send({ role: 'admin' });
    expect(res.status).toBe(400);
  });

  test('changing phone number resets verification', async () => {
    User.findOne.mockReturnValue({ lean: () => Promise.resolve({ uid: 'alice', phoneNumber: '111' }) });
    User.findOneAndUpdate.mockResolvedValue({ uid: 'alice' });
    await request(app).put('/api/users/alice').set(AUTH).send({ phoneNumber: '222' });
    const [, update] = User.findOneAndUpdate.mock.calls[0];
    expect(update.$set.isPhoneVerified).toBe(false);
  });
});

describe('security PIN', () => {
  test('set-pin rejects missing / non-numeric / wrong-length PINs', async () => {
    for (const newPin of [undefined, 'abcd', '123', '1234567', 1234]) {
      const res = await request(app).post('/api/users/set-pin').set(AUTH).send({ newPin });
      expect(res.status).toBe(400);
    }
    expect(User.findOne).not.toHaveBeenCalled();
  });

  test('verify-pin locks out after repeated failures', async () => {
    const hash = await bcrypt.hash('1234', 4);
    const lockedUntil = new Date(Date.now() + 10 * 60 * 1000);
    User.findOne.mockReturnValue({
      select: () => ({
        lean: () => Promise.resolve({ uid: 'alice', securityPin: hash, pinFailedAttempts: 0, pinLockedUntil: lockedUntil }),
      }),
    });
    const res = await request(app).post('/api/users/verify-pin').set(AUTH).send({ pin: '1234' });
    expect(res.status).toBe(429);
  });

  test('wrong PIN increments the counter; 5th wrong guess sets a lock', async () => {
    const hash = await bcrypt.hash('1234', 4);
    User.findOne.mockReturnValue({
      select: () => ({
        lean: () => Promise.resolve({ uid: 'alice', securityPin: hash, pinFailedAttempts: 4, pinLockedUntil: null }),
      }),
    });
    User.findOneAndUpdate = jest.fn(() => ({ select: () => Promise.resolve({ uid: 'alice', pinFailedAttempts: 5 }) }));
    const res = await request(app).post('/api/users/verify-pin').set(AUTH).send({ pin: '0000' });
    expect(res.status).toBe(401);
    expect(User.findOneAndUpdate.mock.calls[0][1]).toEqual({ $inc: { pinFailedAttempts: 1 } });
    const [, update] = User.updateOne.mock.calls[0];
    expect(update.$set.pinLockedUntil).toBeInstanceOf(Date);
  });

  test('correct PIN succeeds and clears counters', async () => {
    const hash = await bcrypt.hash('1234', 4);
    User.findOne.mockReturnValue({
      select: () => ({
        lean: () => Promise.resolve({ uid: 'alice', securityPin: hash, pinFailedAttempts: 2, pinLockedUntil: null }),
      }),
    });
    const res = await request(app).post('/api/users/verify-pin').set(AUTH).send({ pin: '1234' });
    expect(res.status).toBe(200);
    expect(res.body.valid).toBe(true);
    expect(User.updateOne.mock.calls[0][1].$set).toEqual({ pinFailedAttempts: 0, pinLockedUntil: null });
  });
});

describe('public forms', () => {
  test('support: invalid email -> 400, no email sent', async () => {
    const res = await request(app)
      .post('/api/support')
      .send({ firstName: 'A', email: 'not-an-email', message: 'hi' });
    expect(res.status).toBe(400);
    expect(sendZyncEmail).not.toHaveBeenCalled();
  });

  test('support: newline in name cannot inject headers into subject', async () => {
    const res = await request(app)
      .post('/api/support')
      .send({ firstName: 'Bob\r\nBcc: evil@x.com', lastName: 'L', email: 'b@x.com', message: 'hi' });
    expect(res.status).toBe(200);
    const subject = sendZyncEmail.mock.calls[0][1];
    expect(subject).not.toMatch(/[\r\n]/);
  });

  test('support: oversized message -> 400', async () => {
    const res = await request(app)
      .post('/api/support')
      .send({ firstName: 'A', email: 'a@x.com', message: 'x'.repeat(5001) });
    expect(res.status).toBe(400);
  });

  test('collaborator: invalid username / email rejected', async () => {
    let res = await request(app).post('/api/collaborator').send({ githubUsername: '<script>', email: 'a@x.com' });
    expect(res.status).toBe(400);
    res = await request(app).post('/api/collaborator').send({ githubUsername: 'octocat', email: 'nope' });
    expect(res.status).toBe(400);
  });

  test('collaborator: does not say that it was sent when no mail is set up', async () => {
    sendZyncEmail.mockResolvedValueOnce(null);
    const res = await request(app)
      .post('/api/collaborator')
      .send({ githubUsername: 'octocat', email: 'o@x.com', githubProfileUrl: 'javascript:alert(1)' });
    expect(res.status).toBe(503);
    expect(res.body.success).toBeUndefined();
    expect(sendZyncEmail.mock.calls[0][2]).not.toContain('javascript:');
  });

  test('support: does not say that it was sent when it was not', async () => {
    sendZyncEmail.mockResolvedValueOnce(null);
    const res = await request(app).post('/api/support').send({ firstName: 'A', email: 'a@x.com', message: 'hi' });
    expect(res.status).toBe(503);
  });
});

describe('formValidation helpers', () => {
  const v = require('../utils/formValidation');
  test('only https github.com profile URLs are accepted', () => {
    expect(v.safeGithubProfileUrl('https://github.com/octocat')).toBe('https://github.com/octocat');
    expect(v.safeGithubProfileUrl('javascript:alert(1)')).toBeNull();
    expect(v.safeGithubProfileUrl('https://evil.com/github.com')).toBeNull();
    expect(v.safeGithubProfileUrl('http://github.com/x')).toBeNull();
  });
  test('stripControlChars removes CR/LF', () => {
    expect(v.stripControlChars('a\r\nb')).toBe('a b');
  });
});

describe('error handling', () => {
  test('malformed JSON -> 400', async () => {
    const res = await request(app)
      .post('/api/support')
      .set('Content-Type', 'application/json')
      .send('{bad');
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/invalid json/i);
  });
});

describe('LinkedIn OAuth state', () => {
  const OLD = { ...process.env };
  afterAll(() => { process.env = OLD; });

  test('callback without matching state cookie is rejected', async () => {
    const res = await request(app).get('/api/linkedin/callback?code=abc&state=forged');
    // Either not configured, or rejected for invalid state; never proceeds to token exchange.
    expect(res.status).toBe(302);
    expect(res.headers.location).toMatch(/error=/);
  });
});

describe('questions for the database in a request', () => {
  const { refuseOperators } = require('../utils/noOperators');
  const app = express().use(express.json(), refuseOperators, (req, res) => res.json({ ok: true }));

  test.each([[{ $ne: null }], [{ a: [{ uid: { $gt: '' } }] }]])('%j is refused', async (body) => {
    expect((await request(app).post('/').send(body)).status).toBe(400);
  });
  test('ordinary text and lists pass', async () => {
    const body = { text: 'costs $5', list: ['$ne', { price$: 1 }], none: null };
    expect((await request(app).post('/').send(body)).status).toBe(200);
  });
});
