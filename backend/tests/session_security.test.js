/** Active time and the activity list: who may see what, and that time is counted once. */
const express = require('express');
const request = require('supertest');
const { useLiveDb } = require('./helpers/liveDb');

jest.setTimeout(30000);
jest.mock('../middleware/authMiddleware', () => (req, res, next) => {
  const uid = req.headers['x-test-uid'];
  if (!uid) return res.status(401).json({ message: 'Unauthorized' });
  req.user = { uid };
  next();
});

const Session = require('../models/Session');
const Team = require('../models/Team');
const User = require('../models/User');

const app = express();
app.use(express.json());
app.use('/api/sessions', require('../routes/sessionRoutes'));
const today = new Date().toISOString().slice(0, 10);
const call = (method, path, uid) => request(app)[method](`/api/sessions${path}`).set(uid ? { 'x-test-uid': uid } : {});
const beat = (uid, day = today) => call('post', '/active', uid).send({ day });
const seen = async (uid) => (await call('get', `?today=${today}`, uid)).body;

useLiveDb();
beforeEach(async () => {
  for (const uid of ['olga', 'adam', 'mate', 'stranger']) await User.create({ uid, email: `${uid}@t.com`, displayName: uid });
  await Team.create({ name: 'T', inviteCode: 'CODE123', ownerId: 'olga', admins: ['adam'], members: ['olga', 'adam', 'mate'] });
});

test('without a login nothing answers', async () => {
  expect((await call('get', `?today=${today}`)).status).toBe(401);
  expect((await beat()).status).toBe(401);
  expect((await call('delete', '')).status).toBe(401);
});

test('a minute counts once, however many windows are open', async () => {
  expect((await beat('mate')).body).toEqual({ seconds: 60 });
  expect((await beat('mate')).body).toEqual({ seconds: 60 });
  await Session.updateMany({}, { $set: { endTime: new Date(Date.now() - 60000) } });
  expect((await beat('mate')).body).toEqual({ seconds: 120 });
  expect((await seen('mate')).people).toEqual([expect.objectContaining({ uid: 'mate', days: { [today]: 120 } })]);
});

test('only a day near today is accepted', async () => {
  for (const day of [undefined, 'today', '2020-01-01', '2099-01-01', { $ne: '' }]) expect((await beat('mate', day === undefined ? null : day)).status).toBe(400);
  expect((await call('get', '', 'mate')).status).toBe(400);
});

test('the owner and admins see their team, members and strangers only themselves', async () => {
  await beat('mate');
  const uids = async (uid) => (await seen(uid)).people.map((person) => person.uid);
  expect((await uids('olga')).sort()).toEqual(['adam', 'mate', 'olga']);
  expect((await uids('adam')).sort()).toEqual(['adam', 'mate', 'olga']);
  expect(await uids('mate')).toEqual(['mate']);
  expect(await uids('stranger')).toEqual(['stranger']);
});

test('somebody can delete what was recorded about them, and only that', async () => {
  await beat('mate');
  await beat('olga');
  expect((await call('delete', '', 'mate')).status).toBe(200);
  expect((await Session.find().lean()).map((row) => row.userId)).toEqual(['olga']);
});
