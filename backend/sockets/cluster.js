const { createAdapter } = require('@socket.io/redis-adapter');
const { createRedisClient } = require('../utils/redisClient');

let shared = false;

/**
 * Lets several servers act as one: an event sent on one server reaches people
 * who are connected to another. Needs REDIS_URL. Without it, or when Redis
 * cannot be reached at the start, Zync runs as a single server.
 */
const joinCluster = async (io) => {
  if (!process.env.REDIS_URL) return false;
  // Events are only worth sending now, so nothing waits for a lost connection.
  let connected = false;
  const reconnectStrategy = (retries) =>
    connected ? Math.min(retries * 200, 5000) : retries > 3 ? new Error('Redis cannot be reached') : 200;
  const publisher = createRedisClient({ disableOfflineQueue: true, reconnectStrategy });
  const subscriber = createRedisClient({ reconnectStrategy });
  for (const client of [publisher, subscriber]) {
    client.on('error', (error) => console.error('[Sockets] Redis connection:', error.message));
  }
  try {
    await Promise.all([publisher.connect(), subscriber.connect()]);
    connected = true;
    // While Redis is away, people on this server still get their updates.
    const publish = publisher.publish.bind(publisher);
    publisher.publish = (...args) => publish(...args).catch(() => 0);
    io.adapter(createAdapter(publisher, subscriber, { requestsTimeout: 3000, publishOnSpecificResponseChannel: true }));
    shared = true;
    console.log('[Sockets] Live updates are shared between servers through Redis');
    return true;
  } catch (error) {
    console.warn('[Sockets] Redis is not reachable; live updates stay on this server:', error.message);
    for (const client of [publisher, subscriber]) if (client.isOpen) client.destroy();
    return false;
  }
};

/** Whether other servers may hold connections too. */
const isShared = () => shared;

/** The connections in these rooms, on all servers, or on this one while Redis is away. */
const socketsIn = async (namespace, rooms) => {
  try {
    return await namespace.in(rooms).fetchSockets();
  } catch {
    return namespace.local.in(rooms).fetchSockets();
  }
};

module.exports = { isShared, joinCluster, socketsIn };
