/**
 * Sends the server's errors to Sentry, which writes an email about a new one.
 * Off without SENTRY_DSN. Only Sentry's core is used: @sentry/node also measures
 * speed, for which it changes how modules load and needs 40 MB of our 512.
 *
 * A report holds the error, the place in the code and the request's method and
 * path. Never its content, headers or address, and never who asked.
 */
const { clean, format, redactText } = require('./redact');

const HOUR = 60 * 60 * 1000;
// The free plan takes 5,000 a month. The same error once an hour is enough.
const PER_DAY = 150;

let scope = null;
const lastSent = new Map();
let day = { start: 0, sent: 0 };

const throughFetch = (createTransport) => (options) =>
  createTransport(options, async ({ body }) => {
    const answer = await fetch(options.url, {
      method: 'POST',
      headers: options.headers,
      body,
      signal: AbortSignal.timeout(10000),
    });
    await answer.arrayBuffer();
    return {
      statusCode: answer.status,
      headers: {
        'x-sentry-rate-limits': answer.headers.get('x-sentry-rate-limits'),
        'retry-after': answer.headers.get('retry-after'),
      },
    };
  });

/** @returns {boolean} whether errors are reported */
function start() {
  const dsn = String(process.env.SENTRY_DSN || '').trim();
  if (!dsn || scope) return Boolean(scope);
  const Sentry = { ...require('@sentry/core'), ...require('@sentry/core/server') };
  const client = new Sentry.ServerRuntimeClient({
    dsn,
    environment: process.env.NODE_ENV || 'development',
    release: process.env.RENDER_GIT_COMMIT,
    platform: 'node',
    runtime: { name: 'node', version: process.version },
    stackParser: Sentry.createStackParser(Sentry.nodeStackLineParser()),
    integrations: [Sentry.linkedErrorsIntegration()],
    dataCollection: { userInfo: false },
    transport: throughFetch(Sentry.createTransport),
    beforeSend: withoutPrivateData,
  });
  scope = new Sentry.Scope();
  scope.setClient(client);
  client.init();
  return true;
}

function withoutPrivateData(event) {
  delete event.user;
  delete event.request;
  delete event.breadcrumbs;
  if (event.message) event.message = redactText(event.message);
  for (const exception of event.exception?.values || []) {
    exception.value = redactText(exception.value || '');
    for (const frame of exception.stacktrace?.frames || []) delete frame.vars;
  }
  if (event.extra) event.extra = clean(event.extra);
  return event;
}

/** The same problem has the same key, whichever note or attempt it is about. */
const keyOf = (args) => format(args).split('\n')[0].replace(/[0-9a-f]{8,}|\d+/gi, '#').slice(0, 300);

function allowed(key, now = Date.now()) {
  if (now - day.start > 24 * HOUR) day = { start: now, sent: 0 };
  if (day.sent >= PER_DAY || now - (lastSent.get(key) ?? -Infinity) < HOUR) return false;
  if (lastSent.size > 500) lastSent.clear();
  lastSent.set(key, now);
  day.sent += 1;
  return true;
}

/** @param args What was given to `console.error`. */
function report(args, request) {
  if (!scope) return;
  try {
    const error = args.find((arg) => arg instanceof Error);
    // Somebody still asked while the server was stopping.
    if (error?.name === 'MongoClientClosedError') return;
    const key = keyOf(args);
    if (!allowed(key)) return;
    const now = scope.clone();
    if (request) now.setTags({ request: request.id, method: request.method });
    now.setExtras({ log: format(args.filter((arg) => arg !== error)), path: request?.path });
    if (error) {
      now.captureException(error);
    } else {
      now.setFingerprint([key]);
      now.captureMessage(format(args), 'error');
    }
  } catch {
    // Reporting a problem must never make another one.
  }
}

/** Waits until everything is sent, for a server that is about to stop. */
const flush = async (ms = 2000) => {
  try {
    await scope?.getClient().flush(ms);
  } catch {
    // Then it is not sent. The log has it.
  }
};

module.exports = { start, report, flush };
