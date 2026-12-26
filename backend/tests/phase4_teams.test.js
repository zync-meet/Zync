/** Phase 4: what owners, admins and members of a team may do, and the activity list. */
const bcrypt = require('bcryptjs');
const express = require('express');
const request = require('supertest');
const { until, useLiveDb } = require('./helpers/liveDb');

jest.setTimeout(30000);
jest.mock('../middleware/authMiddleware', () => (req, _res, next) => {
  req.user = { uid: req.headers.authorization.split(' ')[1] };
  next();
});
jest.mock('../services/mailer', () => ({ sendZyncEmail: jest.fn(async () => ({})) }));
jest.mock('../services/pushNotificationService', () => ({ sendPushNotification: jest.fn(async () => {}) }));

const Activity = require('../models/Activity');
const Notification = require('../models/Notification');
const Team = require('../models/Team');
const User = require('../models/User');
const { sendZyncEmail } = require('../services/mailer');

const app = express();
app.use(express.json());
app.use('/teams', require('../routes/teamRoutes'));
useLiveDb();

const call = (uid, method, path, body = {}) =>
  request(app)[method](`/teams${path}`).set('Authorization', `Bearer ${uid}`).send(body);
let team;
const at = (path) => `/${team._id}${path}`;
const reload = () => Team.findById(team._id).lean();
beforeEach(async () => {
  jest.clearAllMocks();
  const securityPin = await bcrypt.hash('1234', 4);
  team = await Team.create({ name: 'Core', inviteCode: '123456', ownerId: 'own', admins: ['adm', 'adm2'], members: ['own', 'adm', 'adm2', 'mem'] });
  const other = await Team.create({ name: 'Other', inviteCode: '654321', ownerId: 'own', members: ['own'] });
  await User.create(
    ['own', 'adm', 'adm2', 'mem', 'new', 'out'].map((uid) => ({
      uid, email: `${uid}@x.com`, displayName: uid, securityPin,
      teamMemberships: uid === 'own' ? [String(other._id), String(team._id)] : [String(team._id)],
    }))
  );
});

test('the owner and the admins hear about a request, and an admin can accept it', async () => {
  const asked = await call('new', 'post', '/join', { inviteCode: '123456' });
  expect(asked.body).toEqual({ id: String(team._id), name: 'Core', status: 'pending' }); // nothing about the members yet
  await until(async () => (await Notification.countDocuments({ type: 'team-request' })) === 3);
  expect((await call('mem', 'post', at('/accept-member'), { userId: 'new' })).status).toBe(403);
  expect((await call('mem', 'get', at('/details'))).body.pendingMemberDetails).toEqual([]);
  expect((await call('adm', 'get', at('/details'))).body.pendingMemberDetails).toHaveLength(1);
  expect((await call('adm', 'post', at('/accept-member'), { userId: 'new' })).status).toBe(200);
  expect((await reload()).members).toContain('new');
  expect((await call('adm2', 'post', at('/accept-member'), { userId: 'new' })).status).toBe(400);
});

test('an admin can rename, invite to the chosen team and remove members, but not touch admins or the owner', async () => {
  expect((await call('adm', 'patch', at('/name'), { name: 'Core 2' })).status).toBe(200);
  expect((await call('mem', 'patch', at('/name'), { name: 'Mine' })).status).toBe(403);
  await call('own', 'post', '/invite', { teamId: String(team._id), email: 'x@y.com' });
  expect(sendZyncEmail.mock.calls[0][1]).toContain('Core 2'); // not the owner's first team
  expect((await call('mem', 'post', '/invite', { teamId: String(team._id), email: 'x@y.com' })).status).toBe(403);
  expect((await call('adm', 'delete', at('/members/adm2'))).status).toBe(403);
  expect((await call('adm', 'delete', at('/members/own'))).status).toBe(400);
  expect((await call('adm', 'delete', at('/members/mem'))).status).toBe(200);
  expect((await User.findOne({ uid: 'mem' })).teamMemberships).toEqual([]);
  for (const path of ['/promote-admin', '/demote-admin']) {
    expect((await call('adm', 'post', at(path), { userId: 'adm2' })).status).toBe(403);
  }
  expect((await call('adm', 'delete', at(''), { pin: '1234' })).status).toBe(403);
});

test('an admin who leaves or is removed has no rights left', async () => {
  await call('adm', 'post', at('/leave'));
  await call('own', 'delete', at('/members/adm2'));
  expect((await reload()).admins).toEqual([]);
  expect((await call('adm', 'get', at('/activity'))).status).toBe(403);
});

test('handing over needs the PIN and leaves the old owner as admin', async () => {
  expect((await call('own', 'post', at('/transfer-ownership'), { newOwnerId: 'adm', pin: '9999' })).status).toBe(401);
  expect((await call('own', 'post', at('/transfer-ownership'), { newOwnerId: 'out', pin: '1234' })).status).toBe(400);
  expect((await call('own', 'post', at('/transfer-ownership'), { newOwnerId: 'adm', pin: '1234' })).status).toBe(200);
  const after = await reload();
  expect(after.ownerId).toBe('adm');
  expect([...after.admins].sort()).toEqual(['adm2', 'own']);
});

test('guessing the PIN locks it, also here', async () => {
  for (let i = 0; i < 5; i += 1) await call('own', 'delete', at(''), { pin: '0000' });
  expect((await call('own', 'delete', at(''), { pin: '1234' })).status).toBe(429);
  expect(await reload()).not.toBeNull();
});

test('deleting a team takes it off every member and removes its activity', async () => {
  await call('adm', 'patch', at('/name'), { name: 'Core 2' });
  expect((await call('own', 'delete', at(''), { pin: '1234' })).status).toBe(200);
  expect(await Activity.countDocuments({ teamId: String(team._id) })).toBe(0);
  expect((await User.findOne({ uid: 'own' })).teamMemberships).toHaveLength(1);
  expect((await User.findOne({ uid: 'mem' })).teamMemberships).toHaveLength(0);
});

test('activity says who did what, newest first, to the owner and admins only', async () => {
  await call('own', 'post', at('/promote-admin'), { userId: 'mem' });
  await call('own', 'post', at('/promote-admin'), { userId: 'mem' }); // nothing new
  await call('adm', 'patch', at('/name'), { name: 'Core 2' });
  const list = (await call('mem', 'get', at('/activity'))).body;
  expect(list.map((row) => [row.action, row.actor.name, row.target?.name, row.detail])).toEqual([
    ['team-renamed', 'adm', undefined, 'Core 2'],
    ['admin-added', 'own', 'mem', ''],
  ]);
  expect((await call('out', 'get', at('/activity'))).status).toBe(403);
  expect((await call('own', 'get', '/not-an-id/activity')).status).toBe(404);
});
