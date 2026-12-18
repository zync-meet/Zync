/**
 * @fileoverview gatewayDb.js
 *
 * MongoDB connection handling for the Kilo Code Gateway (kilo-gateway-server.js).
 *
 * The gateway's AI proxy routes don't need MongoDB, so a database outage must
 * never take the whole process down. This module:
 *   - connects in the background and retries with exponential backoff,
 *   - never calls process.exit on a Mongo error,
 *   - exposes requireDb, a middleware that answers 503 while Mongo is down,
 *     for the routes that do need it.
 */

'use strict';

const mongoose = require('mongoose');

const BASE_DELAY_MS = 2000;
const MAX_DELAY_MS = 60000;

const state = {
  attempts: 0,
  lastError: null,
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
 * Resolves immediately; never rejects and never exits the process.
 */
function connectWithRetry(uri, { log = console, connectOptions = {} } = {}) {
  if (!uri) {
    log.warn('[kilo-gateway] MONGO_URI is not set: database routes will answer 503.');
    return;
  }

  // Without a listener, a connection 'error' event would be thrown as uncaught.
  if (!mongoose.connection.listenerCount('error')) {
    mongoose.connection.on('error', (err) => {
      state.lastError = err.message;
      log.error('[kilo-gateway] MongoDB error:', err.message);
    });
    mongoose.connection.on('disconnected', () => {
      if (!state.stopped) log.warn('[kilo-gateway] MongoDB disconnected; mongoose will reconnect.');
    });
    mongoose.connection.on('reconnected', () => log.log('[kilo-gateway] MongoDB reconnected'));
  }

  const attempt = () => {
    if (state.stopped) return;
    state.attempts += 1;
    mongoose
      .connect(uri, { serverSelectionTimeoutMS: 10000, ...connectOptions })
      .then(() => {
        state.lastError = null;
        log.log(`[kilo-gateway] MongoDB connected (attempt ${state.attempts})`);
      })
      .catch((err) => {
        state.lastError = err.message;
        if (state.stopped) return;
        const delay = backoffDelay(state.attempts);
        log.error(
          `[kilo-gateway] MongoDB connection failed (attempt ${state.attempts}): ${err.message}. ` +
            `Retrying in ${Math.round(delay / 1000)}s; AI routes keep serving.`
        );
        state.retryTimer = setTimeout(attempt, delay);
        if (state.retryTimer.unref) state.retryTimer.unref();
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

/** Express middleware: 503 while MongoDB is unavailable. */
function requireDb(req, res, next) {
  if (isDbReady()) return next();
  res.set('Retry-After', '30');
  return res.status(503).json({
    error: 'Database temporarily unavailable. Please try again shortly.',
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
  requireDb,
  dbStatus,
};
