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
const mongoose = require('mongoose');
const { socketsIn } = require('./cluster');
const { verifySocketHandshake } = require('./socketAuth');
const { relatedUids } = require('../services/peopleService');

const STATUSES = new Set(['online', 'away', 'offline']);
const EVENT = 'user-status-changed';

/** The people who may see this person's status: those they share a team, project or chat with. */
const audienceOf = async (uid) => {
  if (mongoose.connection.readyState !== 1) return [];
  try {
    const people = await relatedUids(uid);
    people.delete(uid);
    return [...people];
  } catch (error) {
    console.error('[PresenceSocket] Could not load people:', error);
    return [];
  }
};

/**
 * Who is online. The status lives on the connection itself (`socket.data`), so
 * it is right on every server and disappears with the connection.
 */
module.exports = (io) => {
  const presence = io.of('/presence');

  presence.on('connection', async (socket) => {
    const uid = await verifySocketHandshake(socket);
    if (!uid) {
      console.warn(`[PresenceSocket] Unauthenticated connection rejected (${socket.id})`);
      socket.disconnect();
      return;
    }
    socket.data = Object.assign(socket.data || {}, { uid, status: 'online', since: new Date() });
    socket.join(uid);

    const tell = async (status) => {
      const people = await audienceOf(uid);
      if (people.length) presence.to(people).emit(EVENT, { userId: uid, status, lastSeen: new Date() });
    };

    socket.on('update-status', async (status) => {
      if (typeof status !== 'string' || !STATUSES.has(status)) return;
      Object.assign(socket.data, { status, since: new Date() });
      await tell(status);
    });
    socket.on('disconnect', async (reason) => {
      // Everybody is connected again in a moment, and the database is closing.
      if (reason === 'server shutting down') return;
      const others = await socketsIn(presence, uid);
      // Another tab, maybe on another server, keeps the person online.
      if (others.every((other) => other.id === socket.id)) await tell('offline');
    });

    const people = await audienceOf(uid);
    const sockets = people.length ? await socketsIn(presence, people) : [];
    socket.emit(
      'initial-status',
      sockets.map(({ data }) => ({ uid: data.uid, status: data.status, lastSeen: data.since }))
    );
    if (people.length) presence.to(people).emit(EVENT, { userId: uid, status: 'online', lastSeen: new Date() });
  });
};
