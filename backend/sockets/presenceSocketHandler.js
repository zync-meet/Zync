/**
 * @fileoverview Online-presence namespace (/presence).
 *
 * - Identity comes from the verified handshake token.
 * - A user is "offline" only when their LAST socket disconnects (multiple tabs /
 *   devices are common; closing one tab used to mark the user offline for
 *   everyone while they were still connected elsewhere).
 * - Client-supplied statuses are whitelisted so a client can't broadcast
 *   arbitrary values/objects to every other connected user.
 */
const { verifySocketHandshake } = require('./socketAuth');
const logger = console;

const ALLOWED_STATUSES = new Set(['online', 'away', 'offline']);
const OFFLINE_PURGE_MS = 30000;

// uid -> { status, lastSeen }
const onlineUsers = new Map();
// uid -> number of live sockets
const socketCounts = new Map();

module.exports = (io) => {
  const presenceNamespace = io.of('/presence');

  presenceNamespace.on('connection', async (socket) => {
    const userId = await verifySocketHandshake(socket);
    if (!userId) {
      logger.warn(`[PresenceSocket] Unauthenticated connection rejected (${socket.id})`);
      socket.disconnect();
      return;
    }

    socket.join(userId);
    socketCounts.set(userId, (socketCounts.get(userId) || 0) + 1);

    const now = new Date();
    onlineUsers.set(userId, { status: 'online', lastSeen: now });

    const initialStatus = [];
    for (const [uid, data] of onlineUsers.entries()) {
      if (uid !== userId) initialStatus.push({ uid, ...data });
    }
    socket.emit('initial-status', initialStatus);

    socket.broadcast.emit('user-status-changed', {
      userId,
      status: 'online',
      lastSeen: now,
    });

    socket.on('disconnect', () => {
      const remaining = (socketCounts.get(userId) || 1) - 1;
      if (remaining > 0) {
        // Still connected from another tab/device: stay online.
        socketCounts.set(userId, remaining);
        return;
      }
      socketCounts.delete(userId);

      const when = new Date();
      onlineUsers.set(userId, { status: 'offline', lastSeen: when });
      socket.broadcast.emit('user-status-changed', {
        userId,
        status: 'offline',
        lastSeen: when,
      });

      const purge = setTimeout(() => {
        const entry = onlineUsers.get(userId);
        if (entry && entry.status === 'offline' && !socketCounts.has(userId)) {
          onlineUsers.delete(userId);
        }
      }, OFFLINE_PURGE_MS);
      if (typeof purge.unref === 'function') purge.unref();
    });

    socket.on('update-status', (newStatus) => {
      if (typeof newStatus !== 'string' || !ALLOWED_STATUSES.has(newStatus)) return;
      const when = new Date();
      onlineUsers.set(userId, { status: newStatus, lastSeen: when });
      socket.broadcast.emit('user-status-changed', {
        userId,
        status: newStatus,
        lastSeen: when,
      });
    });
  });
};
