/** Phase 4: group and project chat, editing, replies, reactions, search and files. */
const http = require('http');
const express = require('express');
const mongoose = require('mongoose');
const request = require('supertest');
const { Server } = require('socket.io');
const { until, useLiveDb } = require('./helpers/liveDb');

jest.setTimeout(30000);
jest.mock('../middleware/authMiddleware', () => (req, _res, next) => {
  req.user = { uid: req.headers.authorization.split(' ')[1] };
  next();
});
jest.mock('../sockets/socketAuth', () => ({ verifySocketHandshake: jest.fn(async (socket) => socket.handshake.auth.uid || null) }));
jest.mock('../services/pushNotificationService', () => ({ sendPushNotification: jest.fn(async () => {}) }));
const { sendPushNotification } = require('../services/pushNotificationService');

const Message = require('../models/Message');
const ChatState = require('../models/ChatState');
const Notification = require('../models/Notification');
const Project = require('../models/Project');
const Team = require('../models/Team');
const User = require('../models/User');

const app = express();
app.use(express.json());
app.use('/chat', require('../routes/chatRoutes'));
app.use('/users', require('../routes/userRoutes'));
app.use('/api/upload', require('../routes/uploadRoutes'));
useLiveDb({ indexes: [Message, ChatState] });

let io;
let httpServer;
const clients = [];
beforeAll(async () => {
  httpServer = http.createServer();
  io = new Server(httpServer);
  require('../sockets/chatSocketHandler')(io);
  await new Promise((resolve) => httpServer.listen(0, resolve));
});
afterEach(() => clients.splice(0).forEach((client) => client.close()));
afterAll(() => new Promise((resolve) => io.close(resolve)));

/** A connected person, with everything they received. */
const connect = async (uid) => {
  const { io: open } = require('socket.io-client');
  const client = open(`http://localhost:${httpServer.address().port}/chat`, { auth: { uid }, transports: ['websocket'], forceNew: true });
  clients.push(client);
  client.received = [];
  client.onAny((event, data) => client.received.push({ event, data }));
  client.got = (event) => client.received.filter((item) => item.event === event).map((item) => item.data);
  await new Promise((resolve) => client.on('connect', resolve));
  await until(async () => (await io.of('/chat').in(uid).fetchSockets()).length);
  return client;
};
const call = (uid, method, path, body) => {
  const call_ = request(app)[method](path).set('Authorization', `Bearer ${uid}`);
  return body === undefined ? call_ : call_.send(body);
};
const say = async (uid, chatId, text, more = {}) => {
  const res = await call(uid, 'post', `/chat/${chatId}/messages`, { text, ...more });
  expect(res.status).toBe(200);
  return res.body;
};
const texts = async (uid, chatId, query = '') =>
  (await call(uid, 'get', `/chat/history/${chatId}${query}`)).body.map((message) => message.text);

let project;
beforeEach(async () => {
  jest.clearAllMocks();
  const users = await User.create(
    ['ana', 'ben', 'cleo', 'zed'].map((uid) => ({ uid, email: `${uid}@x.com`, displayName: uid[0].toUpperCase() + uid.slice(1) }))
  );
  await Team.create({ name: 'Core', inviteCode: '111111', ownerId: 'ana', members: ['ana', 'ben', 'cleo'] });
  project = await Project.create({ name: 'Web', description: 'd', ownerId: users[0]._id, ownerUid: 'ana', team: ['ben'] });
});
const newGroup = async (members = ['ben', 'cleo']) => (await call('ana', 'post', '/chat/groups', { name: 'Launch', members })).body.id;

describe('one to one', () => {
  test('only people who know each other can write; the server decides who the sender is', async () => {
    expect((await call('zed', 'post', '/chat/ana_zed/messages', { text: 'hi' })).status).toBe(403);
    expect((await call('zed', 'post', '/chat/ana_ben/messages', { text: 'hi' })).status).toBe(404);
    expect((await call('zed', 'get', '/chat/history/ana_ben')).status).toBe(404);
    const message = await say('ben', 'ana_ben', 'hi', { senderId: 'ana', senderName: 'Boss' });
    expect(message).toMatchObject({ senderId: 'ben', senderName: 'Ben', receiverId: 'ana' });
  });

  test('a pending chat request can be written, and answering opens the chat', async () => {
    await User.updateOne({ uid: 'ana' }, { $set: { chatRequests: [{ senderId: 'zed', status: 'pending' }] } });
    expect((await call('zed', 'post', '/chat/ana_zed/messages', { text: 'Hello?', type: 'request' })).status).toBe(200);
    expect((await call('zed', 'post', '/chat/ana_zed/messages', { text: 'And again' })).status).toBe(403);
    await User.updateOne({ uid: 'ana' }, { $set: { connections: ['zed'] } });
    await say('ana', 'ana_zed', 'Hi Zed');
    await say('zed', 'ana_zed', 'Thanks');
  });

  test('an accepted request starts the chat with its message; search shows no addresses', async () => {
    const found = await call('zed', 'get', '/users/search?query=an');
    expect(found.body).toEqual([{ uid: 'ana', displayName: 'Ana', photoURL: null }]);
    expect((await call('zed', 'get', '/users/search?query=x.com')).body).toEqual([]);
    expect((await call('zed', 'get', '/users/search?query=ANA@x.com')).body).toHaveLength(1);
    await call('zed', 'post', '/users/chat-request', { recipientId: 'ana', message: 'Can we talk?' });
    expect((await call('ana', 'post', '/users/chat-request/respond', { senderId: 'zed', status: 'accepted' })).status).toBe(200);
    expect(await texts('ana', 'ana_zed')).toEqual(['Can we talk?']);
  });

  test('history is the newest page, and older pages follow', async () => {
    await Message.insertMany(
      Array.from({ length: 120 }, (_, i) => ({ chatId: 'ana_ben', senderId: 'ana', receiverId: 'ben', text: `m${i}`, senderName: 'Ana' }))
    );
    const newest = (await call('ana', 'get', '/chat/history/ana_ben')).body;
    expect(newest.map((m) => m.text)).toEqual(Array.from({ length: 50 }, (_, i) => `m${70 + i}`));
    expect((await texts('ana', 'ana_ben', `?before=${newest[0].id}`))[0]).toBe('m20');
  });

  test('sending twice with the same id saves one message', async () => {
    const [a, b] = await Promise.all([1, 2].map(() => say('ana', 'ana_ben', 'once', { clientId: 'client-id-1' })));
    expect(a.id).toBe(b.id);
    expect(await Message.countDocuments()).toBe(1);
  });

  test('looking for a message sent before does not read all the others', async () => {
    await Message.syncIndexes();
    const find = jest.spyOn(Message, 'findOne');
    await say('ana', 'ana_ben', 'new', { clientId: 'client-id-2' });
    const [asked] = find.mock.calls.find(([filter]) => filter.clientId);
    find.mockRestore();
    const plan = await Message.find(asked).explain('queryPlanner');
    expect(JSON.stringify(plan.queryPlanner.winningPlan)).toContain('"indexName":"senderId_1_clientId_1"');
  });

  test('delivered, seen, unread and the inbox follow what really happens', async () => {
    const ana = await connect('ana');
    const first = await say('ana', 'ana_ben', 'are you there');
    expect(first.delivered).toBe(false);
    await until(() => sendPushNotification.mock.calls.length === 1);
    expect((await call('ben', 'get', '/chat/unread-count')).body.count).toBe(1);

    const ben = await connect('ben');
    await until(() => ana.got('message-delivered').length);
    await say('ana', 'ana_ben', 'now?');
    await until(() => ben.got('new-message').length);
    await until(async () => (await Notification.findOne({ userId: 'ben' }))?.count === 2);
    expect(sendPushNotification).toHaveBeenCalledTimes(1); // Ben is online now

    await call('ben', 'post', '/chat/ana_ben/read');
    await until(() => ana.got('message-seen').length);
    expect(ana.got('message-seen')[0].messageIds).toHaveLength(2);
    expect((await call('ben', 'get', '/chat/unread-count')).body.count).toBe(0);
    expect((await Notification.findOne({ userId: 'ben' })).readAt).not.toBeNull();
  });

  test('clearing a chat hides it only for the person who clears', async () => {
    await say('ana', 'ana_ben', 'old');
    await call('ana', 'post', '/chat/ana_ben/clear');
    expect(await texts('ana', 'ana_ben')).toEqual([]);
    expect(await texts('ben', 'ana_ben')).toEqual(['old']);
    await say('ben', 'ana_ben', 'new');
    expect(await texts('ana', 'ana_ben')).toEqual(['new']);
    expect((await call('ana', 'get', '/chat/search?q=old')).body).toEqual([]);
  });
});

describe('groups and projects', () => {
  test('a group reaches its members live, and nobody else', async () => {
    const [ben, zed] = [await connect('ben'), await connect('zed')];
    const id = await newGroup();
    await say('ana', id, 'Welcome');
    await until(() => ben.got('new-message').length);
    expect(zed.received).toEqual([]);
    expect((await call('zed', 'get', `/chat/history/${id}`)).status).toBe(404);
    const [row] = (await call('ben', 'get', '/chat')).body.filter((chat) => chat.type === 'group');
    expect(row).toMatchObject({ id, name: 'Launch', unread: 1, lastMessage: { text: 'Welcome' } });
    expect(row.members.map((member) => member.name).sort()).toEqual(['Ana', 'Ben', 'Cleo']);
    await until(async () => (await Notification.findOne({ userId: 'ben', title: 'Ana in Launch' }))?.link.includes('chat='));
  });

  test('only known people can be added, and only the owner can remove others', async () => {
    expect((await call('ana', 'post', '/chat/groups', { name: 'X', members: ['zed'] })).status).toBe(403);
    expect((await call('ana', 'post', '/chat/groups', { name: ' ', members: ['ben'] })).status).toBe(400);
    const id = await newGroup(['ben']);
    expect((await call('ben', 'post', `/chat/${id}/members`, { uids: ['cleo'] })).status).toBe(200);
    expect((await call('ben', 'delete', `/chat/${id}/members/cleo`)).status).toBe(403);
    expect((await call('ana', 'delete', `/chat/${id}/members/cleo`)).status).toBe(200);
    expect((await call('cleo', 'get', `/chat/history/${id}`)).status).toBe(404);
  });

  test('when the owner leaves, the group goes on; when all leave, it is gone', async () => {
    const id = await newGroup(['ben']);
    await say('ana', id, 'bye');
    await call('ana', 'delete', `/chat/${id}/members/ana`);
    expect((await call('ben', 'patch', `/chat/${id}`, { name: 'Mine now' })).status).toBe(200);
    expect((await call('ben', 'get', '/chat')).body.find((chat) => chat.id === id)).toMatchObject({ name: 'Mine now', ownerId: 'ben' });
    await call('ben', 'delete', `/chat/${id}/members/ben`);
    expect(await Message.countDocuments()).toBe(0);
  });

  test('project chat follows the people of the project', async () => {
    const id = `project:${project._id}`;
    await say('ben', id, 'Shipping today');
    expect((await call('cleo', 'get', `/chat/history/${id}`)).status).toBe(404);
    await Project.updateOne({ _id: project._id }, { $set: { team: ['cleo'] } });
    expect(await texts('cleo', id)).toEqual(['Shipping today']);
    expect((await call('ben', 'post', `/chat/${id}/messages`, { text: 'still here?' })).status).toBe(404);
  });
});

describe('messages', () => {
  test('edit, reply and delete; only your own', async () => {
    const id = await newGroup();
    const first = await say('ana', id, 'Helo');
    expect((await call('ben', 'patch', `/chat/messages/${first.id}`, { text: 'x' })).status).toBe(403);
    expect((await call('ana', 'patch', `/chat/messages/${first.id}`, { text: 'Hello' })).body).toMatchObject({ text: 'Hello' });
    const answer = await say('ben', id, 'Hi', { replyTo: first.id });
    expect(answer.replyTo).toMatchObject({ senderName: 'Ana', text: 'Hello' });
    expect((await call('ben', 'delete', `/chat/messages/${first.id}`)).status).toBe(403);
    await call('ana', 'delete', `/chat/messages/${first.id}`);
    const [gone, reply] = (await call('cleo', 'get', `/chat/history/${id}`)).body;
    expect(gone).toMatchObject({ text: null });
    expect(gone.deletedAt).toBeTruthy();
    expect(reply.replyTo.text).toBe('Deleted message');
    expect((await call('ana', 'patch', `/chat/messages/${first.id}`, { text: 'back' })).status).toBe(409);
  });

  test('a reply cannot quote a message from another chat', async () => {
    const secret = await say('ana', 'ana_cleo', 'secret');
    const message = await say('ben', 'ana_ben', 'x', { replyTo: secret.id });
    expect(message.replyTo).toBeUndefined();
  });

  test('reactions add up and can be taken back', async () => {
    const id = await newGroup();
    const { id: message } = await say('ana', id, 'Done!');
    await Promise.all(['ben', 'cleo'].map((uid) => call(uid, 'post', `/chat/messages/${message}/reactions`, { emoji: '👍' })));
    const { reactions } = await Message.findById(message).lean();
    expect(reactions).toHaveLength(1);
    expect([...reactions[0].users].sort()).toEqual(['ben', 'cleo']);
    await call('ben', 'post', `/chat/messages/${message}/reactions`, { emoji: '👍' });
    const last = await call('cleo', 'post', `/chat/messages/${message}/reactions`, { emoji: '👍' });
    expect(last.body.reactions).toEqual([]);
    expect((await call('ben', 'post', `/chat/messages/${message}/reactions`, { emoji: '<b>' })).status).toBe(400);
    expect((await call('zed', 'post', `/chat/messages/${message}/reactions`, { emoji: '👍' })).status).toBe(404);
  });

  test('search finds words only in your own chats', async () => {
    const id = await newGroup();
    await say('ana', id, 'The invoice (final)');
    await say('ana', 'ana_ben', 'invoice for Ben');
    const search = async (uid, q, chatId = '') => (await call(uid, 'get', `/chat/search?q=${encodeURIComponent(q)}&chatId=${chatId}`)).body;
    expect(await search('ben', 'INVOICE')).toHaveLength(2);
    expect(await search('cleo', 'invoice')).toHaveLength(1);
    expect(await search('zed', 'invoice')).toHaveLength(0);
    expect(await search('ana', '(final)')).toHaveLength(1);
    expect(await search('ana', 'invoice', id)).toHaveLength(1);
  });

  test('typing reaches the others in the chat only', async () => {
    const id = await newGroup(['ben']);
    const [ana, ben, cleo] = [await connect('ana'), await connect('ben'), await connect('cleo')];
    cleo.emit('typing', { chatId: id, isTyping: true });
    ana.emit('typing', { chatId: id, isTyping: true, name: 'Ana' });
    await until(() => ben.got('user-typing').length);
    expect(ben.got('user-typing')).toEqual([{ chatId: id, userId: 'ana', name: 'Ana', isTyping: true }]);
    ana.emit('typing', null);
    ana.emit('send-message', { chatId: 'x_y', text: 'no' });
    await until(() => ana.got('chat-error').length);
  });
});

describe('invitations', () => {
  const invite = (uid, chatId) => call(uid, 'post', `/chat/${chatId}/messages`, { type: 'project-invite', projectId: String(project._id) });

  test('the owner invites; the invited person joins once', async () => {
    expect((await invite('ben', 'ben_cleo')).status).toBe(403);
    const { body } = await invite('ana', 'ana_cleo');
    const join = (uid) => call(uid, 'post', `/chat/messages/${body.id}/join`);
    expect((await join('ben')).status).toBe(404);
    expect((await join('ana')).status).toBe(400);
    expect((await join('cleo')).body).toEqual({ projectId: String(project._id) });
    expect((await Project.findById(project._id)).team).toEqual(['ben', 'cleo']);

    // Removed later: the old invitation does not bring them back.
    await Project.updateOne({ _id: project._id }, { $pull: { team: 'cleo' } });
    expect((await join('cleo')).status).toBe(409);
    expect((await Project.findById(project._id)).team).toEqual(['ben']);
  });

  test('photos and files of a chat are listed for its people only', async () => {
    await say('ana', 'ana_ben', 'only text');
    expect((await call('ben', 'get', '/chat/ana_ben/files')).body).toEqual([]);
    expect((await call('cleo', 'get', '/chat/ana_ben/files')).status).toBe(404);
  });
});

describe('files', () => {
  const upload = (uid, name = 'plan.pdf', type = 'application/pdf') =>
    request(app).post('/api/upload').set('Authorization', `Bearer ${uid}`).attach('file', Buffer.from('%PDF-data'), { filename: name, contentType: type });

  test('a file can be read by the people in the chat, and goes away with the message', async () => {
    const file = (await upload('ana', 'plan é.pdf')).body;
    expect(file.originalname).toBe('plan é.pdf');
    expect((await call('ben', 'get', file.fileUrl)).status).toBe(404); // not sent yet
    expect((await call('ben', 'post', '/chat/ana_ben/messages', { type: 'file', fileUrl: file.fileUrl })).status).toBe(400); // not his
    const message = await say('ana', 'ana_ben', '', { type: 'file', fileUrl: file.fileUrl, fileName: 'fake.exe' });
    expect(message).toMatchObject({ fileName: 'plan é.pdf', fileSize: 9 });
    const read = await call('ben', 'get', file.fileUrl).buffer();
    expect(read.status).toBe(200);
    expect(read.headers['x-content-type-options']).toBe('nosniff');
    expect((await call('cleo', 'get', file.fileUrl)).status).toBe(404);
    await call('ana', 'delete', `/chat/messages/${message.id}`);
    expect((await call('ben', 'get', file.fileUrl)).status).toBe(404);
    expect(await mongoose.connection.db.collection('chatfiles.chunks').countDocuments()).toBe(0);
  });

  test('pages and scripts are refused, and storage has a limit', async () => {
    expect((await upload('ana', 'x.html', 'text/html')).status).toBeGreaterThanOrEqual(400);
    process.env.CHAT_STORAGE_LIMIT_MB = '0.000001';
    try {
      expect((await upload('ana')).status).toBe(507);
    } finally {
      delete process.env.CHAT_STORAGE_LIMIT_MB;
    }
  });
});
