/** Phase 4: changes made offline can be sent twice safely; canvases are notes. */
const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const Y = require('yjs');
const { MongoMemoryServer } = require('mongodb-memory-server');

jest.setTimeout(30000);
process.env.ENCRYPTION_KEY = 'mock-key';

jest.mock('../middleware/authMiddleware.js', () =>
  jest.fn((req, res, next) => {
    req.user = { uid: req.headers['x-test-uid'] || 'owner' };
    next();
  })
);
jest.mock('../services/mailer.js', () => ({ sendZyncEmail: jest.fn(() => Promise.resolve()) }));
jest.mock('../services/pushNotificationService.js', () => ({ sendPushNotification: jest.fn(() => Promise.resolve()) }));
jest.mock('../utils/githubInstallation.js', () => ({ getInstallationOctokit: jest.fn(), invalidateInstallationCaches: jest.fn() }));

const Note = require('../models/Note');
const Project = require('../models/Project');
const ProjectTask = require('../models/ProjectTask');
const Step = require('../models/Step');
const TaskComment = require('../models/TaskComment');
const Team = require('../models/Team');
const User = require('../models/User');

let app, mongo, project, step;
const as = (uid, method, path, body) => request(app)[method](`/projects/${path}`).set('x-test-uid', uid).send(body);
const taskPath = (task) => `${project._id}/steps/${step._id}/tasks/${task._id || task.id}`;
const newTask = async (uid, body) => {
  const res = await as(uid, 'post', `${project._id}/quick-task`, body);
  expect(res.status).toBe(200);
  return res.body.task;
};
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  app = express();
  app.use(express.json());
  app.use('/projects', require('../routes/projectRoutes'));
  app.use('/notes', require('../routes/noteRoutes'));
});
afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});
beforeEach(async () => {
  for (const collection of Object.values(mongoose.connection.collections)) await collection.deleteMany({});
  const owner = await User.create({ uid: 'owner', email: 'o@t.com', displayName: 'Olga' });
  for (const uid of ['member', 'mate', 'stranger']) await User.create({ uid, email: `${uid}@t.com`, displayName: uid });
  await Team.create({ name: 'T', inviteCode: 'C', ownerId: 'owner', members: ['owner', 'mate'] });
  project = await Project.create({ name: 'P', description: 'd', ownerId: owner._id, ownerUid: 'owner', team: ['member'] });
  step = await Step.create({ title: 'Backlog', order: 0, projectId: project._id });
});

const ID = 'a1b2c3d4e5f60718293a4b5c';

test('a task made offline keeps its id, and sending it twice makes one task', async () => {
  const first = await newTask('member', { id: ID, title: 'Offline' });
  const again = await newTask('member', { id: ID, title: 'Offline' });
  expect([first.id, again.id].map(String)).toEqual([ID, ID]);
  expect(await ProjectTask.countDocuments()).toBe(1);
  expect((await as('member', 'put', taskPath({ id: ID }), { status: 'Done' })).status).toBe(200);
});

test("somebody else's task id is refused, a strange id is ignored", async () => {
  await newTask('member', { id: ID, title: 'Mine' });
  expect((await as('owner', 'post', `${project._id}/quick-task`, { id: ID, title: 'Other' })).status).toBe(409);
  expect((await newTask('member', { id: { $ne: 1 }, title: 'Odd' })).id).not.toBe(ID);
});

test('a comment made offline is kept once', async () => {
  const task = await newTask('member', { title: 'T' });
  const path = `${project._id}/tasks/${task.id}/comments`;
  for (let i = 0; i < 2; i += 1) {
    const res = await as('member', 'post', path, { id: ID, text: 'Hello' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ id: ID, text: 'Hello' });
  }
  expect(await TaskComment.countDocuments()).toBe(1);
});

describe('canvas', () => {
  const notes = (uid, method, path = '', body) => request(app)[method](`/notes${path}`).set('x-test-uid', uid).send(body);

  test('is a note with its own kind', async () => {
    expect((await notes('owner', 'post', '', { title: 'Board', kind: 'canvas' })).body.kind).toBe('canvas');
    expect((await notes('owner', 'post', '', { title: 'Text', kind: 'other' })).body.kind).toBe('text');
  });

  test('a copy has the drawing, but not the people', async () => {
    const doc = new Y.Doc();
    doc.getMap('canvas').set('format', 1);
    doc.getMap('elements').set('a', { id: 'a', text: 'Hi' });
    const board = await Note.create({
      title: 'Board', kind: 'canvas', ownerId: 'owner', permissions: { mate: 'viewer' }, sharedWith: ['mate'],
      yjsState: Buffer.from(Y.encodeStateAsUpdate(doc)), yjsVersion: 3,
    });
    expect((await notes('stranger', 'post', `/${board._id}/duplicate`)).status).toBe(404);
    const res = await notes('mate', 'post', `/${board._id}/duplicate`);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ title: 'Board (Copy)', kind: 'canvas', ownerId: 'mate', myAccess: 'owner' });
    expect(res.body.yjsState).toBeUndefined();

    const copy = await Note.findById(res.body.id || res.body._id).select('+yjsState');
    expect(copy.sharedWith).toHaveLength(0);
    const opened = new Y.Doc();
    Y.applyUpdate(opened, new Uint8Array(copy.yjsState));
    expect(opened.getMap('elements').get('a')).toEqual({ id: 'a', text: 'Hi' });
  });
});
