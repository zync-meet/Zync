const { createClient } = require('redis');

let client = null;
let ready = false;

/** A new connection with this server's settings. Most code wants the shared one below. */
function createRedisClient({ reconnectStrategy, ...options } = {}) {
  const url = process.env.REDIS_URL || 'redis://localhost:6379';
  const on = (value) => ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
  const useTls = process.env.REDIS_TLS?.trim() ? on(process.env.REDIS_TLS) : url.startsWith('rediss://');
  return createClient({
    url: useTls ? url.replace(/^redis:\/\//i, 'rediss://') : url.replace(/^rediss:\/\//i, 'redis://'),
    RESP: 2, // Every Redis provider speaks this older protocol; the newer one brings Zync nothing.
    ...options,
    socket: {
      connectTimeout: 5000,
      socketTimeout: 0,
      keepAlive: true,
      keepAliveInitialDelay: 10000,
      tls: useTls,
      // Off only on purpose, for a Redis whose certificate nobody signed.
      rejectUnauthorized: useTls ? on(process.env.REDIS_TLS_REJECT_UNAUTHORIZED?.trim() || 'true') : undefined,
      reconnectStrategy,
    },
  });
}

/** Never gives up on a Redis that is set up: it is used again as soon as it is back. */
const keepTrying = (retries) => {
  if (!process.env.REDIS_URL && retries > 3) return new Error('There is no Redis on this computer');
  const delay = Math.min(1000 * 2 ** retries, 60000);
  console.warn(`[Redis] Reconnecting in ${delay / 1000}s (attempt ${retries + 1})`);
  return delay;
};

/** The shared connection of this server. */
function getRedisClient() {
  if (!client) {
    client = createRedisClient({ reconnectStrategy: keepTrying });

    client.on('ready', () => {
      ready = true;
      console.log('[Redis] Client ready');
    });

    client.on('error', (err) => {
      ready = false;
      const untrusted = /certificate|CERT_/i.test(`${err.message} ${err.code}`);
      console.error('[Redis] Client error:', err.message, untrusted ? '(only if you trust this Redis anyway: REDIS_TLS_REJECT_UNAUTHORIZED=false)' : '');
    });

    client.on('end', () => {
      ready = false;
      console.warn('[Redis] Connection closed');
    });
  }

  return client;
}

function isAvailable() {
  return ready && client !== null && client.isReady;
}

async function connectRedis() {
  try {
    const c = getRedisClient();
    await c.connect();
    console.log('[Redis] Connected successfully');
  } catch (err) {
    console.warn(`[Redis] Connection failed — server continues without cache: ${err.message}`);
  }
}

module.exports = { createRedisClient, getRedisClient, isAvailable, connectRedis };
