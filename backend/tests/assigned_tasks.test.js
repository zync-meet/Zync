/** What happens when a task is given to somebody. */
const express = require('express');
const request = require('supertest');
const { until, useLiveDb } = require('./helpers/liveDb');

jest.setTimeout(30000);
process.env.ENCRYPTION_KEY = 'mock-key';

jest.mock('../middleware/authMiddleware', () => (req, _res, next) => {
  req.user = { uid: req.headers['x-test-uid'] };
  next();
});
jest.mock('../services/mailer', () => ({ sendZyncEmail: jest.fn(async () => ({})) }));
jest.mock('../services/pushNotificationService', () => ({ sendPushNotification: jest.fn(async () => {}) }));
jest.mock('../utils/cache', () => ({ getJson: jest.fn(async () => null), setJson: jest.fn(), invalidate: jest.fn(async () => {}) }));
jest.mock('../utils/githubInstallation', () => ({ getInstallationOctokit: jest.fn(async () => ({ request: async () => ({ data: {} }) })) }));

const cache = require('../utils/cache');
const { sendZyncEmail } = require('../services/mailer');
const { sendPushNotification } = require('../services/pushNotificationService');
const Project = require('../models/Project');
const ProjectTask = require('../models/ProjectTask');
const Session = require('../models/Session');
const Team = require('../models/Team');
const User = require('../models/User');

const taskIO = { emitToProject: jest.fn(), emitToUser: jest.fn() };
const app = express();
app.use(express.json());
app.set('taskIO', taskIO);
app.use('/projects', require('../routes/projectRoutes'));

useLiveDb();
let project;
beforeEach(async () => {
  jest.clearAllMocks();
  const olga = await User.create({ uid: 'olga', email: 'o@t.com', displayName: 'Olga' });
  await User.create({ uid: 'mate', email: 'm@t.com', displayName: 'Mate' });
  await User.create({ uid: 'stranger', email: 's@t.com', displayName: 'Stranger' });
  await Team.create({ name: 'T', inviteCode: 'CODE123', ownerId: 'olga', members: ['olga', 'mate'] });
  project = await Project.create({ name: 'P', ownerId: olga._id, ownerUid: 'olga', team: [], githubRepoOwner: 'olga-gh', githubRepoName: 'repo' });
});
const give = (assignedTo, title = 'Write the copy') =>
  request(app).post(`/projects/${project._id}/quick-task`).set('x-test-uid', 'olga').send({ title, assignedTo });

test('a task gets a number, and a commit code when the project has a repository', async () => {
  const { status, body } = await give('mate');
  expect(status).toBe(200);
  expect(body.task).toMatchObject({ title: 'Write the copy', status: 'Ready', number: 1, assignedTo: 'mate' });
  expect(body.task.commitCode).toMatch(/^\d{10}$/);
});

test('it works for a project without GitHub', async () => {
  await Project.updateOne({ _id: project._id }, { githubRepoOwner: null, githubRepoName: null });
  const { status, body } = await give('mate');
  expect(status).toBe(200);
  expect(body.task.commitCode).toBeFalsy();
});

test('the person hears about it by email, push, socket and in the activity log', async () => {
  await give('mate');
  await until(() => Session.exists({ eventType: 'task-assigned', userId: 'mate' }));
  await until(() => sendPushNotification.mock.calls.length);
  expect(sendZyncEmail).toHaveBeenCalledWith('m@t.com', expect.any(String), expect.any(String), expect.any(String));
  expect(sendPushNotification).toHaveBeenCalledWith('mate', expect.objectContaining({ title: 'New Task Assigned' }));
  const event = expect.objectContaining({ projectId: String(project._id) });
  expect(taskIO.emitToProject).toHaveBeenCalledWith(String(project._id), 'task-created', event);
  expect(taskIO.emitToUser).toHaveBeenCalledWith('mate', 'task-assigned', event);
  expect(cache.invalidate).toHaveBeenCalledWith('projects:olga', 'projects:mate');
});

test('nobody is told about a task they gave to themselves', async () => {
  const { body } = await give('olga');
  expect(body.task.assignedTo).toBe('olga');
  expect(sendZyncEmail).not.toHaveBeenCalled();
});

test('a stranger cannot be given a task', async () => {
  expect((await give('stranger')).status).toBe(400);
});

test('finishing a task is in the activity of who did it', async () => {
  const { body } = await give('mate');
  const { stepId } = await ProjectTask.findById(body.task._id || body.task.id).lean();
  const id = body.task._id || body.task.id;
  const { status } = await request(app).put(`/projects/${project._id}/steps/${stepId}/tasks/${id}`).set('x-test-uid', 'mate').send({ status: 'Done' });
  expect(status).toBe(200);
  await until(() => Session.exists({ eventType: 'task-done', userId: 'mate', title: 'Finished: Write the copy' }));
});
