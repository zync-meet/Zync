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
const mockMessage = {
  exists: jest.fn(() => Promise.resolve(null)),
  create: jest.fn(),
  deleteMany: jest.fn(async () => ({})),
  updateMany: jest.fn(async () => ({})),
  find: jest.fn(),
};
jest.mock('../models/Note', () => mockNote);
jest.mock('../models/Folder', () => mockFolder);
jest.mock('../models/Project', () => mockProject);
jest.mock('../models/Message', () => mockMessage);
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

const makeIo = () => {
  const ns = {};
  return {
    of: (name) => {
      if (!ns[name]) {
        ns[name] = {
          _h: {},
          on: (e, cb) => { ns[name]._h[e] = cb; },
          to: jest.fn(() => ({ emit: jest.fn() })),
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

  test('chat: participants only', () => {
    expect(access.isChatParticipant('alice_bob', 'alice')).toBe(true);
    expect(access.isChatParticipant('alice_bob', 'mallory')).toBe(false);
    expect(access.isValidChatPair('alice_bob', 'alice', 'bob')).toBe(true);
    expect(access.isValidChatPair('alice_bob', 'alice', 'mallory')).toBe(false);
    expect(access.isValidChatPair('alice_bob', 'mallory', 'alice')).toBe(false);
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
    expect(socket.join).not.toHaveBeenCalled();
    expect(socket._emitted.some((e) => e[0] === 'note-access-denied')).toBe(true);

    socket._handlers['note-update']({ noteId: VALID_ID, update: [1, 2, 3] });
    expect(socket.to).not.toHaveBeenCalled();
  });

  test('stranger cannot register presence (presence-join / join_note)', async () => {
    mockNote.findById.mockReturnValue(chain({ ownerId: 'alice', permissions: {}, sharedWith: [] }));
    const { io, socket } = await connect('mallory');
    await socket._handlers['presence-join']({ noteId: VALID_ID, displayName: 'x' });
    await socket._handlers['join_note']({ noteId: VALID_ID, userName: 'x' });
    expect(socket.join).not.toHaveBeenCalled();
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
      expect(socket.join).not.toHaveBeenCalled();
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
    expect(mallory.join).not.toHaveBeenCalled();
    expect(mallory._emitted.some((e) => e[0] === 'project-access-denied')).toBe(true);

    const bob = makeSocket('bob');
    await io.of('/tasks')._h.connection(bob);
    await bob._handlers['join-project'](VALID_ID);
    expect(bob.join).toHaveBeenCalledWith(`project:${VALID_ID}`);

    ns.emitToProject(VALID_ID, 'task-updated', { a: 1 });
    expect(ns.to).toHaveBeenCalledWith(`project:${VALID_ID}`);
  });
});

describe('chat namespace authorization', () => {
  const connect = async (uid) => {
    const io = makeIo();
    mockMessage.find.mockReturnValue({
      select: () => ({ sort: () => ({ limit: () => ({ lean: async () => [] }) }) }),
      distinct: async () => [],
    });
    require('../sockets/chatSocketHandler')(io);
    const socket = makeSocket(uid);
    await io.of('/chat')._h.connection(socket);
    return { io, socket };
  };

  test('send-message into a chat you are not part of is rejected', async () => {
    const { socket } = await connect('mallory');
    await socket._handlers['send-message']({ chatId: 'alice_bob', receiverId: 'bob', text: 'spoof' });
    expect(mockMessage.create).not.toHaveBeenCalled();
    expect(socket._emitted.some((e) => e[0] === 'chat-error')).toBe(true);
  });

  test('send-message with a receiver outside the chat is rejected', async () => {
    const { socket } = await connect('alice');
    await socket._handlers['send-message']({ chatId: 'alice_bob', receiverId: 'carol', text: 'hi' });
    expect(mockMessage.create).not.toHaveBeenCalled();
  });

  test('legit send-message works', async () => {
    mockMessage.create.mockResolvedValue({ toObject: () => ({ _id: 'm1', text: 'hi' }) });
    const { socket } = await connect('alice');
    await socket._handlers['send-message']({ chatId: 'alice_bob', receiverId: 'bob', text: 'hi' });
    expect(mockMessage.create).toHaveBeenCalledTimes(1);
    expect(mockMessage.create.mock.calls[0][0].senderId).toBe('alice');
  });

  test('clear-chat by a non-participant does NOT delete messages', async () => {
    const { socket } = await connect('mallory');
    await socket._handlers['clear-chat']({ chatId: 'alice_bob', otherUserId: 'bob' });
    expect(mockMessage.deleteMany).not.toHaveBeenCalled();
  });

  test('clear-chat by a participant deletes', async () => {
    const { socket } = await connect('alice');
    await socket._handlers['clear-chat']({ chatId: 'alice_bob', otherUserId: 'bob' });
    expect(mockMessage.deleteMany).toHaveBeenCalledWith({ chatId: 'alice_bob' });
  });

  test('typing indicator into a foreign chat is ignored', async () => {
    const { io, socket } = await connect('mallory');
    await socket._handlers['typing']({ chatId: 'alice_bob', receiverId: 'bob', isTyping: true });
    expect(io.of('/chat').to).not.toHaveBeenCalled();
  });

  test('mark-seen ignores malformed ids and malformed payloads', async () => {
    const { socket } = await connect('bob');
    await socket._handlers['mark-seen']({ messageIds: [{ $ne: 1 }, 'x'] });
    await socket._handlers['mark-seen'](undefined);
    expect(mockMessage.updateMany).not.toHaveBeenCalled();
  });
});

describe('presence namespace', () => {
  test('rejects invalid statuses; stays online until the last tab closes', async () => {
    const io = makeIo();
    require('../sockets/presenceSocketHandler')(io);
    const tab1 = makeSocket('zed');
    const tab2 = makeSocket('zed');
    await io.of('/presence')._h.connection(tab1);
    await io.of('/presence')._h.connection(tab2);

    tab1.broadcast.emit.mockClear();
    tab1._handlers['update-status']({ evil: true });
    tab1._handlers['update-status']('hacked');
    expect(tab1.broadcast.emit).not.toHaveBeenCalled();
    tab1._handlers['update-status']('away');
    expect(tab1.broadcast.emit).toHaveBeenCalledTimes(1);

    tab1.broadcast.emit.mockClear();
    tab1._handlers['disconnect']();
    expect(tab1.broadcast.emit).not.toHaveBeenCalled(); // tab2 still connected

    tab2._handlers['disconnect']();
    expect(tab2.broadcast.emit).toHaveBeenCalledWith(
      'user-status-changed',
      expect.objectContaining({ userId: 'zed', status: 'offline' })
    );
  });
});
