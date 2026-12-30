/** Phase 4: who is online, who is in a note, and chat all work across connections. */
const http = require('http');
const { Server } = require('socket.io');
const { io: open } = require('socket.io-client');
const { until, useLiveDb } = require('./helpers/liveDb');

jest.setTimeout(30000);
jest.mock('../sockets/socketAuth', () => ({ verifySocketHandshake: jest.fn(async (socket) => socket.handshake.auth.uid || null) }));
jest.mock('../sockets/socketAccess', () => ({ getNoteLevel: jest.fn(async () => 'editor') }));

const Team = require('../models/Team');
const User = require('../models/User');

useLiveDb();
let io;
let port;
const clients = [];
beforeAll(async () => {
  const server = http.createServer();
  io = new Server(server);
  require('../sockets/presenceSocketHandler')(io);
  require('../sockets/noteSocketHandler')(io);
  await new Promise((resolve) => server.listen(0, resolve));
  port = server.address().port;
});
beforeEach(async () => {
  await User.create(['ana', 'ben', 'zed'].map((uid) => ({ uid, email: `${uid}@x.com` })));
  await Team.create({ name: 'Core', inviteCode: '1', ownerId: 'ana', members: ['ana', 'ben'] });
});
afterEach(async () => {
  clients.splice(0).forEach((client) => client.close());
  await until(async () => !(await io.of('/presence').fetchSockets()).length);
});
afterAll(() => new Promise((resolve) => io.close(resolve)));

const connect = async (name, uid) => {
  const client = open(`http://localhost:${port}/${name}`, { auth: { uid }, transports: ['websocket'], forceNew: true });
  clients.push(client);
  client.received = [];
  client.onAny((event, data) => client.received.push([event, data]));
  await new Promise((resolve) => client.on('connect', resolve));
  if (name === 'presence') await until(() => client.received.some(([event]) => event === 'initial-status'));
  return client;
};
const statuses = (client) => client.received.filter(([event]) => event === 'user-status-changed').map(([, data]) => `${data.userId} ${data.status}`);

test('only people you work with see that you are online; the last tab decides', async () => {
  const ana = await connect('presence', 'ana');
  const zed = await connect('presence', 'zed');
  const tab1 = await connect('presence', 'ben');
  const tab2 = await connect('presence', 'ben');
  expect(tab1.received.find(([event]) => event === 'initial-status')[1].map((person) => person.uid)).toEqual(['ana']);
  await until(() => statuses(ana).length === 2);
  for (const bad of ['hacked', { evil: true }, null]) tab1.emit('update-status', bad);
  tab1.emit('update-status', 'away');
  await until(() => statuses(ana).includes('ben away'));
  tab1.close();
  await until(async () => (await io.of('/presence').in('ben').fetchSockets()).length === 1);
  tab2.close();
  await until(() => statuses(ana).includes('ben offline'));
  expect(statuses(ana)).toEqual(['ben online', 'ben online', 'ben away', 'ben offline']);
  expect(statuses(zed)).toEqual([]);
});

test('the people in a note are listed once, and leave when their last tab closes', async () => {
  const note = '507f1f77bcf86cd799439011';
  const ana = await connect('notes', 'ana');
  const [tab1, tab2] = [await connect('notes', 'ben'), await connect('notes', 'ben')];
  const people = () => (ana.received.filter(([event]) => event === 'presence_update').pop()?.[1] || []).map((user) => user.id).sort();
  for (const client of [ana, tab1, tab2]) client.emit('join_note', { noteId: note, userName: 'x' });
  await until(() => people().join() === 'ana,ben');
  tab1.close();
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(people()).toEqual(['ana', 'ben']);
  expect(ana.received.some(([event]) => event === 'user_left')).toBe(false);
  tab2.close();
  await until(() => people().join() === 'ana');
  expect(ana.received).toContainEqual(['user_left', 'ben']);
});
