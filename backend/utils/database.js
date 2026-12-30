/**
 * The MongoDB connection of the main server and of the AI gateway.
 *
 * A database that cannot be reached must never stop the server, and the server
 * must find it again by itself. So this keeps trying for as long as it takes,
 * and requireDb answers 503 in the meantime.
 */

'use strict';

const mongoose = require('mongoose');

const BASE_DELAY_MS = 2000;
const MAX_DELAY_MS = 60000;
// How long a request waits for a connection that is just being made, for
// example right after the server woke up.
const GRACE_MS = 5000;

const state = {
  attempts: 0,
  // Known to be unreachable, so nobody waits for it any more.
  down: false,
  retryTimer: null,
  stopped: false,
};

/** True when mongoose has a live connection. */
function isDbReady() {
  return mongoose.connection.readyState === 1;
}

/** Delay before the next attempt: 2s, 4s, 8s … capped at 60s, with jitter. */
function backoffDelay(attempt) {
  const exp = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** Math.max(0, attempt - 1));
  return Math.round(exp / 2 + Math.random() * (exp / 2));
}

/**
 * Connect to MongoDB, retrying in the background until it succeeds.
 * Returns immediately; never throws and never exits the process.
 */
function connectWithRetry(uri, { log = console, label = 'MongoDB', connectOptions = {} } = {}) {
  if (!uri) {
    state.down = true;
    log.warn(`[${label}] MONGO_URI is not set: everything that needs the database answers 503.`);
    return;
  }

  // Without a listener, a connection 'error' event would be thrown as uncaught.
  if (!mongoose.connection.listenerCount('error')) {
    mongoose.connection.on('error', (err) => log.error(`[${label}] Database error:`, err.message));
    mongoose.connection.on('disconnected', () => {
      if (!state.stopped) log.warn(`[${label}] Database connection lost; reconnecting.`);
    });
    mongoose.connection.on('connected', () => {
      state.down = false;
      log.log(`[${label}] Database connected`);
    });
  }

  const attempt = () => {
    if (state.stopped) return;
    state.attempts += 1;
    mongoose.connect(uri, { serverSelectionTimeoutMS: 10000, ...connectOptions }).catch((err) => {
      state.down = true;
      if (state.stopped) return;
      const delay = backoffDelay(state.attempts);
      log.error(
        `[${label}] Database connection failed (attempt ${state.attempts}): ${err.message}. ` +
          `Retrying in ${Math.round(delay / 1000)}s.`
      );
      state.retryTimer = setTimeout(attempt, delay);
      state.retryTimer.unref?.();
    });
  };

  attempt();
}

/** Stop retrying (used by tests and graceful shutdown). */
function stopRetrying() {
  state.stopped = true;
  if (state.retryTimer) clearTimeout(state.retryTimer);
  state.retryTimer = null;
}

let waiting = null;

/** Whether the database can be used, after a short wait if it is just connecting. */
async function waitForDb() {
  if (isDbReady()) return true;
  if (state.down) return false;
  waiting ??= new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      mongoose.connection.off('connected', finish);
      waiting = null;
      if (!isDbReady()) state.down = true;
      resolve(isDbReady());
    };
    const timer = setTimeout(finish, GRACE_MS);
    mongoose.connection.once('connected', finish);
  });
  return waiting;
}

/** Express middleware: 503 while MongoDB is unavailable. */
async function requireDb(req, res, next) {
  if (await waitForDb()) return next();
  res.set('Retry-After', '30');
  return res.status(503).json({
    message: 'Zync cannot reach its database right now. Please try again in a moment.',
    status: 503,
  });
}

/** Snapshot for the /health endpoint. */
function dbStatus() {
  return {
    connected: isDbReady(),
    attempts: state.attempts,
  };
}

module.exports = {
  isDbReady,
  backoffDelay,
  connectWithRetry,
  stopRetrying,
  waitForDb,
  requireDb,
  dbStatus,
};
