/**
 * @fileoverview Realtime collaborative-notes namespace (/notes).
 *
 * Security model
 * --------------
 *  - Authentication: the verified Firebase uid comes from the handshake token
 *    (never from client payloads).
 *  - Authorization: a socket may only join a note room - and therefore read or
 *    inject Yjs updates and see presence - if the user has access to that note
 *    (same rules as the REST API, see utils/noteAccess + sockets/socketAccess).
 *    Viewers receive updates and may share cursor/awareness, but may NOT send
 *    document updates.
 *  - Every event other than join checks that THIS socket actually joined the
 *    note, so a client can't broadcast into a room it never joined.
 */
const logger = require('../utils/logger');
const { verifySocketHandshake } = require('./socketAuth');
const { getNoteLevel } = require('./socketAccess');
const { canEditWithLevel } = require('../utils/noteAccess');
const noteDocStore = require('../services/noteDocStore');
const { isShared, socketsIn } = require('./cluster');
const { setNamespace } = require('../services/noteAccessNews');

const MAX_UPDATE_BYTES = 512 * 1024;

// Below maxHttpBufferSize in index.js, which would drop the connection.
const MAX_YJS_UPDATE_BYTES = 4.5 * 1024 * 1024;
const ACCESS_RECHECK_MS = 60 * 1000;
const CURSOR_DELAY_MS = 150;
const liveRoom = (noteId) => `yjs:${noteId}`;

const sizeOf = (data) => {
  if (data == null) return 0;
  if (typeof data === 'string') return data.length;
  if (data.byteLength !== undefined) return data.byteLength;
  if (data.length !== undefined) return data.length;
  return 0;
};

module.exports = (io) => {
  const notesNamespace = io.of('/notes');
  setNamespace(notesNamespace);

  // Who is in a note is kept on the connections (`socket.data.notes`), so the
  // list is complete when people are connected to different servers.
  const broadcastPresence = async (noteId, leaving = null) => {
    const sockets = await socketsIn(notesNamespace, noteId);
    const users = new Map();
    for (const { id, data } of sockets) {
      const user = id !== leaving && data?.notes?.[noteId];
      if (user) users.set(user.id, user);
    }
    notesNamespace.to(noteId).emit('presence_update', [...users.values()]);
    return users;
  };

  // Cursors move often, so their updates are sent together.
  const waitingCursors = new Map();
  const broadcastSoon = (noteId) => {
    if (waitingCursors.has(noteId)) return;
    waitingCursors.set(noteId, setTimeout(() => {
      waitingCursors.delete(noteId);
      broadcastPresence(noteId);
    }, CURSOR_DELAY_MS));
  };

  const removePresence = async (noteId, socket) => {
    if (!socket.data?.notes?.[noteId]) return;
    delete socket.data.notes[noteId];
    const left = await broadcastPresence(noteId, socket.id);
    if (!left.has(socket.uid)) notesNamespace.to(noteId).emit('user_left', socket.uid);
  };

  // Another server is about to read a note that may have unsaved changes here.
  notesNamespace.on('save-note', (noteId, done) => {
    noteDocStore.flush(noteId).then(() => done(), () => done());
  });
  const saveElsewhere = async (noteId) => {
    if (!isShared()) return;
    await notesNamespace.serverSideEmitWithAck('save-note', noteId).catch((err) => {
      logger.warn('[NoteSocket] A server did not answer:', err.message);
    });
  };

  notesNamespace.on('connection', async (socket) => {
    const authenticatedUid = await verifySocketHandshake(socket);
    if (!authenticatedUid) {
      logger.warn(`[NoteSocket] Unauthenticated connection rejected (${socket.id})`);
      socket.disconnect();
      return;
    }
    socket.uid = authenticatedUid;
    socket.join(authenticatedUid);
    // noteId -> access level, for notes THIS socket has been authorized to join.
    const joined = new Map();
    logger.info('[NoteSocket] User connected:', socket.id, authenticatedUid);

    const validNoteId = (noteId) =>
      typeof noteId === 'string' && noteId.length > 0 && noteId.length <= 64;

    /** Authorize + join. Returns the access level, or null if denied. */
    const authorizeAndJoin = async (noteId) => {
      if (!validNoteId(noteId)) return null;
      const existing = joined.get(noteId);
      if (existing) return existing;
      const level = await getNoteLevel(socket.uid, noteId);
      if (!level) {
        logger.warn(`[NoteSocket] Access denied: ${socket.uid} -> note ${noteId}`);
        socket.emit('note-access-denied', { noteId });
        return null;
      }
      joined.set(noteId, level);
      socket.join(noteId);
      socket.noteId = noteId;
      return level;
    };

    const upsertPresence = (noteId, name, avatarUrl, color) => {
      socket.data = socket.data || {};
      socket.data.notes = socket.data.notes || {};
      socket.data.notes[noteId] = {
        id: socket.uid,
        name: typeof name === 'string' && name ? name.slice(0, 100) : 'Anonymous',
        avatarUrl: typeof avatarUrl === 'string' ? avatarUrl.slice(0, 500) : undefined,
        color: typeof color === 'string' && color ? color.slice(0, 20) : '#3b82f6',
        blockId: null,
        lastActive: Date.now(),
      };
      return broadcastPresence(noteId);
    };

    const touchCursor = (noteId, blockId) => {
      const user = socket.data?.notes?.[noteId];
      if (!user) return false;
      user.blockId = typeof blockId === 'string' ? blockId.slice(0, 64) : null;
      user.lastActive = Date.now();
      return true;
    };

    socket.on('join_note', async (payload) => {
      const { noteId, userName, userAvatar, userColor } = payload || {};
      if (!(await authorizeAndJoin(noteId))) return;
      await upsertPresence(noteId, userName, userAvatar, userColor);
    });

    socket.on('join-note', async (noteId) => {
      if (!(await authorizeAndJoin(noteId))) return;
      socket.to(noteId).emit('user-joined-yjs');
    });

    socket.on('presence-join', async (payload) => {
      const { noteId, displayName, photoURL, color } = payload || {};
      if (!(await authorizeAndJoin(noteId))) return;
      await upsertPresence(noteId, displayName, photoURL, color);
    });

    socket.on('cursor_move', (payload) => {
      const { noteId, blockId } = payload || {};
      if (!joined.has(noteId)) return;
      if (touchCursor(noteId, blockId)) {
        broadcastSoon(noteId);
        notesNamespace.to(noteId).emit('cursor_update', { userId: socket.uid, blockId });
      }
    });

    socket.on('presence-cursor', (payload) => {
      const { noteId, blockId } = payload || {};
      if (!joined.has(noteId)) return;
      if (touchCursor(noteId, blockId)) broadcastSoon(noteId);
    });

    const leave = (noteId) => {
      if (!joined.has(noteId)) return;
      joined.delete(noteId);
      socket.leave(noteId);
      removePresence(noteId, socket);
    };

    socket.on('leave_note', (payload) => leave((payload || {}).noteId));
    socket.on('leave-note', (noteId) => leave(noteId));
    socket.on('presence-leave', (payload) => leave((payload || {}).noteId));

    // Document updates: only owners/editors, only for notes this socket joined.
    socket.on('note-update', (payload) => {
      const { noteId, update } = payload || {};
      const level = joined.get(noteId);
      if (!canEditWithLevel(level)) return;
      if (sizeOf(update) > MAX_UPDATE_BYTES) return;
      socket.to(noteId).emit('note-update', update);
    });

    // Awareness (cursors/selection): any participant, including viewers.
    socket.on('awareness-update', (payload) => {
      const { noteId, update } = payload || {};
      if (!joined.has(noteId)) return;
      if (sizeOf(update) > MAX_UPDATE_BYTES) return;
      socket.to(noteId).emit('awareness-update', update);
    });

    // ---- Live document (stored on the server) -------------------------------
    // Separate events and room from 'note-update' above, which browser tabs
    // opened before this version still use. Their documents have an unrelated
    // history and would duplicate the text if merged.
    const accessCheckedAt = new Map();

    /** Access level, re-read once a minute so revoking access takes effect. */
    const currentLevel = async (noteId) => {
      if (!joined.has(noteId)) return null;
      if (Date.now() - (accessCheckedAt.get(noteId) || 0) > ACCESS_RECHECK_MS) {
        const level = await getNoteLevel(socket.uid, noteId);
        if (!level) {
          joined.delete(noteId);
          socket.leave(noteId);
          socket.leave(liveRoom(noteId));
          removePresence(noteId, socket);
          socket.emit('note-access-denied', { noteId });
          return null;
        }
        joined.set(noteId, level);
        accessCheckedAt.set(noteId, Date.now());
      }
      return joined.get(noteId);
    };

    socket.recheckAccess = async (noteId) => {
      const before = joined.get(noteId);
      accessCheckedAt.delete(noteId);
      const level = await currentLevel(noteId);
      if (level && level !== before) socket.emit('note-access-changed', { noteId });
    };

    const isBytes = (value) => Buffer.isBuffer(value) || value instanceof Uint8Array;

    const withAck = (handler) => async (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try {
        reply(await handler(payload || {}));
      } catch (err) {
        logger.error('[NoteSocket] Live document error:', err);
        reply({ ok: false, reason: 'error' });
      }
    };

    socket.on('yjs-join', withAck(async ({ noteId }) => {
      if (!(await authorizeAndJoin(noteId))) return { ok: false, reason: 'denied' };
      accessCheckedAt.delete(noteId);
      const level = await currentLevel(noteId);
      if (!level) return { ok: false, reason: 'denied' };
      // Join first: an edit made while we load is then delivered, not missed.
      socket.join(liveRoom(noteId));
      await saveElsewhere(noteId);
      const doc = await noteDocStore.load(noteId);
      if (!doc) return { ok: false, reason: 'denied' };
      return { ok: true, level, ...doc };
    }));

    socket.on('yjs-init', withAck(async ({ noteId, update }) => {
      if (!canEditWithLevel(await currentLevel(noteId))) return { ok: false, reason: 'denied' };
      if (!isBytes(update)) return { ok: false, reason: 'error' };
      const result = await noteDocStore.init(noteId, update);
      if (!result) return { ok: false, reason: 'denied' };
      if (result.created) socket.to(liveRoom(noteId)).emit('yjs-ready', { noteId });
      return { ok: true, state: result.state };
    }));

    socket.on('yjs-update', withAck(async ({ noteId, update }) => {
      if (!canEditWithLevel(await currentLevel(noteId))) return { ok: false, reason: 'denied' };
      if (!isBytes(update) || sizeOf(update) > MAX_YJS_UPDATE_BYTES) {
        return { ok: false, reason: 'error' };
      }
      noteDocStore.append(noteId, update);
      socket.to(liveRoom(noteId)).emit('yjs-update', { noteId, update });
      return { ok: true };
    }));

    socket.on('yjs-awareness', (payload) => {
      const { noteId, update } = payload || {};
      if (!joined.has(noteId) || !isBytes(update) || sizeOf(update) > MAX_YJS_UPDATE_BYTES) return;
      socket.to(liveRoom(noteId)).emit('yjs-awareness', { noteId, update });
    });

    socket.on('disconnect', () => {
      // A socket can be in several notes; clean up every one (not just the last).
      for (const noteId of joined.keys()) {
        removePresence(noteId, socket);
      }
      joined.clear();
    });
  });
};
