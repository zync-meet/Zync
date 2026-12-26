/**
 * Socket AUTHORIZATION tests (authentication is covered in socket_auth.test.js).
 *
 * A valid login is not enough: a user may only join note rooms / project rooms
 * and act on chats they actually have access to.
 */
const mockVerifyIdToken = jest.fn(async (token) => {
  const m = /^tok_(.+)$/.exec(token || '');
  if (m) return { uid: m[1] };
  throw new Error('invalid');
});
jest.mock('firebase-admin/auth', () => ({ getAuth: () => ({ verifyIdToken: mockVerifyIdToken }) }));
jest.mock('firebase-admin/app', () => ({ getApps: () => [{}], initializeApp: jest.fn() }));
jest.mock('../services/firebaseAdmin', () => ({ getFirestoreAdmin: jest.fn() }));
jest.mock('../utils/logger', () => ({ debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() }));

const mockNote = { findById: jest.fn() };
const mockFolder = { findById: jest.fn() };
const mockProject = { findById: jest.fn() };
jest.mock('../models/Note', () => mockNote);
jest.mock('../models/Folder', () => mockFolder);
jest.mock('../models/Project', () => mockProject);
jest.mock('../models/User', () => ({ findOne: () => ({ select() { return this; }, lean: async () => null }) }));
jest.mock('../services/notificationService', () => ({ notify: jest.fn(() => Promise.resolve()), markGroupRead: jest.fn(() => Promise.resolve()) }));
// Simulate a connected DB by overriding the (read-only) readyState getter.
const mongooseReal = require('mongoose');
let mockReadyState = 1;
Object.defineProperty(mongooseReal.connection, 'readyState', {
  configurable: true,
  get: () => mockReadyState,
});

const chain = (result) => ({ select: () => ({ lean: async () => result }) });
const VALID_ID = '507f1f77bcf86cd799439011';

const makeSocket = (uid) => {
  const handlers = {};
  const emitted = [];
  const roomEmits = [];
  return {
    id: `sock-${uid}`,
    handshake: { auth: { token: `tok_${uid}` } },
    disconnect: jest.fn(),
    join: jest.fn(),
    leave: jest.fn(),
    emit: jest.fn((...a) => emitted.push(a)),
    to: jest.fn(() => ({ emit: (...a) => roomEmits.push(a) })),
    broadcast: { emit: jest.fn() },
    on: (evt, cb) => { handlers[evt] = cb; },
    rooms: new Set(),
    _handlers: handlers,
    _emitted: emitted,
    _roomEmits: roomEmits,
  };
};

/** Everybody joins a room of their own; that is the only one a stranger gets. */
const ownRoom = (socket) => socket.handshake.auth.token.slice(4);

const makeIo = () => {
  const ns = {};
  return {
    of: (name) => {
      if (!ns[name]) {
        ns[name] = {
          _h: {},
          on: (e, cb) => { ns[name]._h[e] = cb; },
          to: jest.fn(() => ({ emit: jest.fn() })),
          in: jest.fn(() => ({ fetchSockets: async () => [] })),
          emit: jest.fn(),
        };
      }
      return ns[name];
    },
  };
};

beforeEach(() => jest.clearAllMocks());

describe('socketAccess helpers', () => {
  const access = require('../sockets/socketAccess');

  test('note: owner/editor/viewer resolved; stranger denied; bad id denied', async () => {
    mockNote.findById.mockReturnValue(chain({ ownerId: 'alice', permissions: { bob: 'viewer', carol: 'editor' }, sharedWith: [] }));
    expect(await access.getNoteLevel('alice', VALID_ID)).toBe('owner');
    expect(await access.getNoteLevel('bob', VALID_ID)).toBe('viewer');
    expect(await access.getNoteLevel('carol', VALID_ID)).toBe('editor');
    expect(await access.getNoteLevel('mallory', VALID_ID)).toBeNull();
    expect(await access.getNoteLevel('alice', 'not-an-id')).toBeNull();
    expect(await access.getNoteLevel('alice', { $ne: 1 })).toBeNull();
  });

  test('note: folder collaborator gets read-only (viewer)', async () => {
    mockNote.findById.mockReturnValue(chain({ ownerId: 'alice', folderId: VALID_ID, permissions: {}, sharedWith: [] }));
    mockFolder.findById.mockReturnValue(chain({ ownerId: 'alice', collaborators: ['dave'] }));
    expect(await access.getNoteLevel('dave', VALID_ID)).toBe('viewer');
    expect(await access.getNoteLevel('eve', VALID_ID)).toBeNull();
  });

  test('note: folder editors and the folder owner can edit what is inside', async () => {
    mockNote.findById.mockReturnValue(chain({ ownerId: 'zed', folderId: VALID_ID, permissions: { dave: 'viewer' }, sharedWith: [] }));
    mockFolder.findById.mockReturnValue(chain({ ownerId: 'alice', collaborators: ['dave'], collaboratorRoles: { dave: 'editor', eve: 'editor' } }));
    expect(await access.getNoteLevel('dave', VALID_ID)).toBe('editor');
    expect(await access.getNoteLevel('alice', VALID_ID)).toBe('editor');
    expect(await access.getNoteLevel('eve', VALID_ID)).toBeNull(); // no longer a collaborator
  });

  test('project: owner/team allowed, others denied', async () => {
    mockProject.findById.mockReturnValue(chain({ ownerUid: 'alice', team: ['bob'] }));
    expect(await access.canAccessProject('alice', VALID_ID)).toBe(true);
    expect(await access.canAccessProject('bob', VALID_ID)).toBe(true);
    expect(await access.canAccessProject('mallory', VALID_ID)).toBe(false);
    expect(await access.canAccessProject('alice', 'garbage')).toBe(false);
  });
});

describe('notes namespace authorization', () => {
  const connect = async (uid) => {
    const io = makeIo();
    require('../sockets/noteSocketHandler')(io);
    const socket = makeSocket(uid);
    await io.of('/notes')._h.connection(socket);
    return { io, socket };
  };

  test('stranger cannot join a note room or inject updates', async () => {
    mockNote.findById.mockReturnValue(chain({ ownerId: 'alice', permissions: {}, sharedWith: [] }));
    const { socket } = await connect('mallory');
    await socket._handlers['join-note'](VALID_ID);
    expect(socket.join.mock.calls).toEqual([[ownRoom(socket)]]);
    expect(socket._emitted.some((e) => e[0] === 'note-access-denied')).toBe(true);

    socket._handlers['note-update']({ noteId: VALID_ID, update: [1, 2, 3] });
    expect(socket.to).not.toHaveBeenCalled();
  });

  test('stranger cannot register presence (presence-join / join_note)', async () => {
    mockNote.findById.mockReturnValue(chain({ ownerId: 'alice', permissions: {}, sharedWith: [] }));
    const { io, socket } = await connect('mallory');
    await socket._handlers['presence-join']({ noteId: VALID_ID, displayName: 'x' });
    await socket._handlers['join_note']({ noteId: VALID_ID, userName: 'x' });
    expect(socket.join.mock.calls).toEqual([[ownRoom(socket)]]);
    expect(io.of('/notes').to).not.toHaveBeenCalled();
  });

  test('editor can join and send updates', async () => {
    mockNote.findById.mockReturnValue(chain({ ownerId: 'alice', permissions: { bob: 'editor' }, sharedWith: [] }));
    const { socket } = await connect('bob');
    await socket._handlers['join-note'](VALID_ID);
    expect(socket.join).toHaveBeenCalledWith(VALID_ID);
    socket._handlers['note-update']({ noteId: VALID_ID, update: [1, 2, 3] });
    expect(socket.to).toHaveBeenCalledWith(VALID_ID);
  });

  test('viewer can join and share awareness but cannot send document updates', async () => {
    mockNote.findById.mockReturnValue(chain({ ownerId: 'alice', permissions: { vic: 'viewer' }, sharedWith: [] }));
    const { socket } = await connect('vic');
    await socket._handlers['join-note'](VALID_ID);
    socket.to.mockClear();
    socket._handlers['note-update']({ noteId: VALID_ID, update: [9] });
    expect(socket.to).not.toHaveBeenCalled();
    socket._handlers['awareness-update']({ noteId: VALID_ID, update: [9] });
    expect(socket.to).toHaveBeenCalledWith(VALID_ID);
  });

  test('cannot send to a note room the socket never joined (even with access)', async () => {
    mockNote.findById.mockReturnValue(chain({ ownerId: 'alice', permissions: {}, sharedWith: [] }));
    const { socket } = await connect('alice');
    socket._handlers['note-update']({ noteId: VALID_ID, update: [1] });
    socket._handlers['awareness-update']({ noteId: VALID_ID, update: [1] });
    expect(socket.to).not.toHaveBeenCalled();
  });

  test('oversized updates are dropped; malformed payloads do not throw', async () => {
    mockNote.findById.mockReturnValue(chain({ ownerId: 'alice', permissions: {}, sharedWith: [] }));
    const { socket } = await connect('alice');
    await socket._handlers['join-note'](VALID_ID);
    socket.to.mockClear();
    socket._handlers['note-update']({ noteId: VALID_ID, update: new Array(600 * 1024).fill(0) });
    expect(socket.to).not.toHaveBeenCalled();
    expect(() => socket._handlers['note-update'](undefined)).not.toThrow();
    expect(() => socket._handlers['cursor_move'](null)).not.toThrow();
    await expect(socket._handlers['join_note'](undefined)).resolves.toBeUndefined();
  });

  test('DB unavailable -> fail closed', async () => {
    mockReadyState = 0;
    try {
      const { socket } = await connect('alice');
      await socket._handlers['join-note'](VALID_ID);
      expect(socket.join.mock.calls).toEqual([[ownRoom(socket)]]);
    } finally {
      mockReadyState = 1;
    }
  });
});

describe('tasks namespace authorization', () => {
  test('only owner/team can join a project room; emitToProject targets the room', async () => {
    mockProject.findById.mockReturnValue(chain({ ownerUid: 'alice', team: ['bob'] }));
    const io = makeIo();
    const ns = require('../sockets/taskSocketHandler')(io);

    const mallory = makeSocket('mallory');
    await io.of('/tasks')._h.connection(mallory);
    await mallory._handlers['join-project'](VALID_ID);
    expect(mallory.join.mock.calls).toEqual([['mallory']]);
    expect(mallory._emitted.some((e) => e[0] === 'project-access-denied')).toBe(true);

    const bob = makeSocket('bob');
    await io.of('/tasks')._h.connection(bob);
    await bob._handlers['join-project'](VALID_ID);
    expect(bob.join).toHaveBeenCalledWith(`project:${VALID_ID}`);

    ns.emitToProject(VALID_ID, 'task-updated', { a: 1 });
    expect(ns.to).toHaveBeenCalledWith(`project:${VALID_ID}`);
  });
});
