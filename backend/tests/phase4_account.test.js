/** Phase 4: deleting an account removes what is personal and hands over what is shared. */
const express = require('express');
const request = require('supertest');
const { useLiveDb } = require('./helpers/liveDb');

jest.setTimeout(30000);
jest.mock('../middleware/authMiddleware', () => (req, _res, next) => {
  req.user = { uid: req.headers.authorization.split(' ')[1], email: 'ana@x.com' };
  next();
});
jest.mock('../services/mailer', () => ({ sendZyncEmail: jest.fn(async () => ({})) }));
jest.mock('../services/pushNotificationService', () => ({ sendPushNotification: jest.fn(async () => {}) }));
const mockDeleteUser = jest.fn(async () => {});
jest.mock('firebase-admin/auth', () => ({ getAuth: () => ({ deleteUser: (...args) => mockDeleteUser(...args) }) }));

const mongoose = require('mongoose');
const models = require('../models');
const { deleteAccount } = require('../services/accountDeletion');
const chat = require('../services/chatService');

const app = express();
app.use(express.json());
app.use('/users', require('../routes/userRoutes'));
useLiveDb();
const call = (method, path, body = {}) => request(app)[method](`/users${path}`).set('Authorization', 'Bearer ana').send(body);

beforeEach(async () => {
  jest.clearAllMocks();
  const { User, Team, Project, Step, ProjectTask, Folder, Note, Meeting, Notification } = models;
  const [ana] = await User.create([
    { uid: 'ana', email: 'ana@x.com', displayName: 'Ana' },
    { uid: 'ben', email: 'ben@x.com', displayName: 'Ben', connections: ['ana'], closeFriends: ['ana'] },
    { uid: 'cleo', email: 'cleo@x.com', displayName: 'Cleo' },
  ]);
  await Team.create([
    { name: 'Shared', inviteCode: '1', ownerId: 'ana', admins: ['cleo'], members: ['ana', 'ben', 'cleo'] },
    { name: 'Alone', inviteCode: '2', ownerId: 'ana', members: ['ana'] },
    { name: 'Bens', inviteCode: '3', ownerId: 'ben', admins: ['ana'], members: ['ben', 'ana'] },
  ]);
  const [shared, alone] = await Project.create([
    { name: 'Shared', description: 'd', ownerId: ana._id, ownerUid: 'ana', team: ['ben'] },
    { name: 'Alone', description: 'd', ownerId: ana._id, ownerUid: 'ana', team: [] },
  ]);
  for (const project of [shared, alone]) {
    const step = await Step.create({ title: 'Backlog', order: 0, projectId: project._id });
    await ProjectTask.create({ title: `Task in ${project.name}`, stepId: step._id, assignedTo: 'ana', assignedToName: 'Ana', assignedUserIds: ['ana', 'ben'] });
  }
  const folder = await Folder.create({ name: 'Mine', ownerId: 'ana' });
  await Note.create([
    { title: 'Ana note', ownerId: 'ana', sharedWith: ['ben'] },
    { title: 'Ben note', ownerId: 'ben', sharedWith: ['ana'], permissions: { ana: 'editor' }, folderId: String(folder._id) },
  ]);
  const in1h = new Date(Date.now() + 3600000);
  await Meeting.create({ title: 'Ben meets', meetLink: 'https://meet.google.com/x', organizerId: 'ben', startTime: in1h, endTime: in1h, participants: [{ uid: 'ana' }, { uid: 'cleo' }] });
  await Notification.create([{ userId: 'ana', type: 'chat', title: 'x' }, { userId: 'ben', type: 'chat', title: 'Ana', actorId: 'ana' }]);
  const { id } = await chat.createGroup('ana', { name: 'G', members: ['ben', 'cleo'] });
  await chat.send('ana', id, { text: 'group words' });
  await chat.send('ana', 'ana_ben', { text: 'private words' });
  await new Promise((resolve) => setTimeout(resolve, 100)); // notifications are sent in the background
});

test('the preview says what goes and what is handed over', async () => {
  const { body } = await call('get', '/delete/preview');
  expect(body).toMatchObject({
    projects: [{ name: 'Alone', newOwner: null }, { name: 'Shared', newOwner: 'Ben' }],
    teams: [{ name: 'Alone', newOwner: null }, { name: 'Shared', newOwner: 'Cleo' }],
    notes: 1,
    sharedNotes: 1,
  });
});

test('nothing with this account is left, and shared work stays with the others', async () => {
  const { loginRemoved } = await deleteAccount('ana');
  expect(loginRemoved).toBe(true);
  expect(mockDeleteUser).toHaveBeenCalledWith('ana');

  const { Team, Project, ProjectTask, Note, Meeting, Message } = models;
  expect((await Team.find().sort('name').lean()).map((team) => [team.name, team.ownerId, team.members, team.admins])).toEqual([
    ['Bens', 'ben', ['ben'], []],
    ['Shared', 'cleo', ['ben', 'cleo'], []],
  ]);
  expect(await Project.find().select('name ownerUid team').lean()).toMatchObject([{ name: 'Shared', ownerUid: 'ben', team: [] }]);
  expect(await ProjectTask.find().lean()).toMatchObject([{ title: 'Task in Shared', assignedTo: null, assignedUserIds: ['ben'] }]);
  expect(await Note.find().lean()).toMatchObject([{ title: 'Ben note', sharedWith: [], folderId: null }]);
  expect((await Meeting.find().lean())[0].participants.map((person) => person.uid)).toEqual(['cleo']);
  expect(await Message.find().lean()).toMatchObject([{ text: 'group words', senderName: 'Former member' }]);

  // The id may only remain as the sender of that group message.
  for (const { collectionName } of await mongoose.connection.db.collections()) {
    const rows = await mongoose.connection.db.collection(collectionName).find().toArray();
    const text = JSON.stringify(collectionName === 'messages' ? rows.map(({ senderId, ...row }) => row) : rows);
    expect([collectionName, /"ana"|ana@x\.com|Ana\b/.exec(text)]).toEqual([collectionName, null]);
  }
});

test('a code works once, and a wrong guess uses it up', async () => {
  expect((await call('post', '/delete/request')).status).toBe(200);
  const code = async () => (await models.User.findOne({ uid: 'ana' }).select('+deleteConfirmationCode').lean())?.deleteConfirmationCode;
  const real = await code();
  expect(real).toMatch(/^\d{6}$/);
  expect((await call('post', '/delete/confirm', { code: { $ne: null } })).status).toBe(400);
  expect((await call('post', '/delete/confirm', { code: real === '111111' ? '222222' : '111111' })).status).toBe(400);
  expect((await call('post', '/delete/confirm', { code: real })).status).toBe(400);
  await call('post', '/delete/request');
  expect((await call('post', '/delete/confirm', { code: await code() })).body).toEqual({ message: 'Account deleted', loginRemoved: true });
  expect(await models.User.countDocuments({ uid: 'ana' })).toBe(0);
});
