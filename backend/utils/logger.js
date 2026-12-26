/**
 * The server's log. Every line goes through here, also those written with
 * `console`, so none can hold an email address, a token or somebody's text.
 *
 * LOG_LEVEL says how much is written: debug, info (default), warn or error.
 * An error is also reported, see errorReports.js: use `error` for what
 * somebody should look at, and `warn` for what is expected now and then.
 */
const { AsyncLocalStorage } = require('async_hooks');
const { randomBytes } = require('crypto');
const { format, redactText } = require('./redact');
const { report } = require('./errorReports');

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const output = { debug: console.log, info: console.log, warn: console.warn, error: console.error };
const requests = new AsyncLocalStorage();

const write = (level, args) => {
  if (process.env.NODE_ENV === 'test') return;
  const wanted = LEVELS[String(process.env.LOG_LEVEL || '').trim().toLowerCase()] || LEVELS.info;
  const request = requests.getStore();
  if (LEVELS[level] >= wanted) {
    const where = request ? ` [${request.id} ${request.method} ${request.path}]` : '';
    output[level].call(console, `${level.toUpperCase()}${where} ${format(args)}`);
  }
  if (level === 'error') report(args, request);
};

const logger = {
  debug: (...args) => write('debug', args),
  info: (...args) => write('info', args),
  warn: (...args) => write('warn', args),
  error: (...args) => write('error', args),
};

/** Sends everything written with `console` through this log. */
const takeOverConsole = () => {
  // Node writes its own warnings, for example about old functions, as errors.
  const error = (...args) => logger[/^\(node:\d+\)/.test(args[0]) ? 'warn' : 'error'](...args);
  Object.assign(console, { ...logger, log: logger.info, error });
};

/** Gives every request an id, which its log lines and its answer carry. */
const requestContext = (req, res, next) => {
  const request = {
    id: randomBytes(4).toString('hex'),
    method: req.method,
    path: redactText(req.originalUrl.split('?')[0]).slice(0, 200),
  };
  res.set('X-Request-Id', request.id);
  requests.run(request, next);
};

module.exports = { ...logger, takeOverConsole, requestContext };
