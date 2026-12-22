/**
 * Live note documents over real sockets: the server keeps the document, so no
 * device can overwrite newer text with an old or empty copy.
 */
const http = require('http');
const Y = require('yjs');
const { Server } = require('socket.io');

const mockDocs = {};
const mockQuery = (id) => {
  const chain = { select: () => chain, lean: async () => (mockDocs[id] ? { ...mockDocs[id] } : null) };
  return chain;
};
jest.mock('../models/Note', () => ({
  findById: jest.fn((id) => mockQuery(id)),
  updateOne: jest.fn(async (filter, update) => {
    const doc = mockDocs[filter._id];
    if (!doc || (doc.yjsVersion ?? null) !== filter.yjsVersion) return { modifiedCount: 0 };
    Object.assign(doc, update.$set);
    return { modifiedCount: 1 };
  }),
}));
jest.mock('../sockets/socketAccess', () => ({
  getNoteLevel: jest.fn(async (uid) => ({ alice: 'owner', bob: 'editor', vic: 'viewer' })[uid] || null),
}));
jest.mock('firebase-admin/app', () => ({ getApps: () => [{}], initializeApp: jest.fn() }));
jest.mock('firebase-admin/auth', () => ({
  getAuth: () => ({
    // Slow on purpose: messages sent right after connecting must not be lost.
    verifyIdToken: async (token) => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      if (token === 'bad') throw new Error('invalid');
      return { uid: token };
    },
  }),
}));
jest.mock('../services/firebaseAdmin', () => ({ getFirestoreAdmin: jest.fn() }));
jest.mock('../utils/logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));

const store = require('../services/noteDocStore');

const docWith = (text) => {
  const doc = new Y.Doc();
  const paragraph = new Y.XmlElement('paragraph');
  paragraph.insert(0, [new Y.XmlText(text)]);
  doc.getXmlFragment('document').insert(0, [paragraph]);
  return doc;
};
const seedOf = (text) => Y.encodeStateAsUpdate(docWith(text));
const textOf = (state) => {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, new Uint8Array(state));
  return doc.getXmlFragment('document').toString().replace(/<[^>]*>/g, '');
};

let server;
let io;
let url;
const clients = [];
const { io: connect } = require('socket.io-client');
const client = (uid) => {
  const socket = connect(`${url}/notes`, { auth: { token: uid }, forceNew: true });
  clients.push(socket);
  return socket;
};
const ask = (socket, event, payload) => socket.timeout(3000).emitWithAck(event, payload);

beforeAll(async () => {
  server = http.createServer();
  io = new Server(server);
  require('../sockets/socketAuth').registerSocketAuth(io);
  require('../sockets/noteSocketHandler')(io);
  await new Promise((resolve) => server.listen(0, resolve));
  url = `http://127.0.0.1:${server.address().port}`;
});
afterAll(async () => {
  clients.forEach((socket) => socket.disconnect());
  await store.flushAll();
  await new Promise((resolve) => io.close(resolve));
});
beforeEach(() => {
  mockDocs.n1 = { _id: 'n1', content: [{ type: 'paragraph' }] };
});

test('a note without a live document returns its saved content', async () => {
  const joined = await ask(client('alice'), 'yjs-join', { noteId: 'n1' });
  expect(joined).toMatchObject({ ok: true, level: 'owner', state: null, content: mockDocs.n1.content });
});

test('two devices initialising together get one document, not doubled text', async () => {
  const [a, b] = [client('alice'), client('bob')];
  await Promise.all([a, b].map((socket) => ask(socket, 'yjs-join', { noteId: 'n1' })));
  const [ra, rb] = await Promise.all([a, b].map((s) => ask(s, 'yjs-init', { noteId: 'n1', update: seedOf('Hello') })));
  expect(textOf(ra.state)).toBe('Hello');
  expect(Buffer.compare(Buffer.from(ra.state), Buffer.from(rb.state))).toBe(0);
});

test('edits are relayed, stored, and served to the next device', async () => {
  const [a, b] = [client('alice'), client('bob')];
  await ask(a, 'yjs-join', { noteId: 'n1' });
  const { state } = await ask(a, 'yjs-init', { noteId: 'n1', update: seedOf('Hello') });
  await ask(b, 'yjs-join', { noteId: 'n1' });
  const received = new Promise((resolve) => b.once('yjs-update', resolve));

  const doc = new Y.Doc();
  Y.applyUpdate(doc, new Uint8Array(state));
  const before = Y.encodeStateVector(doc);
  doc.getXmlFragment('document').get(0).get(0).insert(5, ' world');
  const update = Y.encodeStateAsUpdate(doc, before);
  expect(await ask(a, 'yjs-update', { noteId: 'n1', update })).toEqual({ ok: true });
  expect((await received).noteId).toBe('n1');

  const later = await ask(client('bob'), 'yjs-join', { noteId: 'n1' });
  expect(textOf(later.state)).toBe('Hello world');
});

test('viewers read but cannot write; strangers and bad tokens get nothing', async () => {
  await store.init('n1', seedOf('Hello'));
  const viewer = client('vic');
  expect(await ask(viewer, 'yjs-join', { noteId: 'n1' })).toMatchObject({ ok: true, level: 'viewer' });
  expect(await ask(viewer, 'yjs-update', { noteId: 'n1', update: seedOf('x') })).toMatchObject({ ok: false });
  expect(await ask(viewer, 'yjs-init', { noteId: 'n1', update: seedOf('x') })).toMatchObject({ ok: false });
  expect(await ask(client('eve'), 'yjs-join', { noteId: 'n1' })).toEqual({ ok: false, reason: 'denied' });
  const error = await new Promise((resolve) => client('bad').once('connect_error', resolve));
  expect(error.message).toBe('unauthorized');
  expect(textOf((await store.load('n1')).state)).toBe('Hello');
});

test('a malformed edit is dropped without losing the note or other edits', async () => {
  await store.init('n1', seedOf('Hello'));
  store.append('n1', new Uint8Array([255, 1, 2, 3]));
  expect(textOf((await store.load('n1')).state)).toBe('Hello');
});

test('an edit is kept and retried when the database write fails', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  const Note = require('../models/Note');
  const doc = docWith('Hello');
  await store.init('n1', Y.encodeStateAsUpdate(doc));
  const before = Y.encodeStateVector(doc);
  doc.getXmlFragment('document').get(0).get(0).insert(5, '!');
  store.append('n1', Y.encodeStateAsUpdate(doc, before));
  Note.updateOne.mockRejectedValueOnce(new Error('db down'));
  await expect(store.load('n1')).rejects.toThrow('db down');
  expect(textOf((await store.load('n1')).state)).toBe('Hello!');
});
