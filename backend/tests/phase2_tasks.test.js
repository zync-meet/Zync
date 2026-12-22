/** Phase 2: task fields, numbers, comments, subtasks and who may be assigned. */
const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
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

const Notification = require('../models/Notification');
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
const inbox = async (uid) => {
  await new Promise((resolve) => setTimeout(resolve, 80));
  return Notification.find({ userId: uid }).lean();
};

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  app = express();
  app.use(express.json());
  app.use('/projects', require('../routes/projectRoutes'));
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

test('a task keeps its due date, priority, labels and position', async () => {
  const task = await newTask('member', { title: ' Plan ', dueDate: '2026-12-31', priority: 'High', labels: ['ui', 'ui', ' api '] });
  expect(task).toMatchObject({ title: 'Plan', dueDate: '2026-12-31', priority: 'High', labels: ['ui', 'api'] });

  const res = await as('member', 'put', taskPath(task), { dueDate: null, priority: null, title: 'Plan B', description: 'why', order: 12.5 });
  expect(res.status).toBe(200);
  expect(await ProjectTask.findById(task.id).lean()).toMatchObject({
    title: 'Plan B', description: 'why', dueDate: null, priority: null, order: 12.5, labels: ['ui', 'api'],
  });
});

test.each([
  [{ dueDate: '2026-02-30' }],
  [{ dueDate: 'tomorrow' }],
  [{ priority: 'Super' }],
  [{ status: 'Whatever' }],
  [{ title: '   ' }],
  [{ labels: 'ui' }],
  [{ order: 'first' }],
  [{ title: { $ne: null } }],
])('rejects %j', async (body) => {
  const task = await newTask('owner', { title: 'A' });
  expect((await as('owner', 'put', taskPath(task), body)).status).toBe(400);
});

test('numbers count up per project, also when created at the same moment', async () => {
  const created = await Promise.all(Array.from({ length: 8 }, (_, i) => newTask('owner', { title: `T${i}` })));
  expect(created.map((task) => task.number).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
});

test('tasks from before numbering get numbers in the order they were made, once', async () => {
  const old = await ProjectTask.create({ title: 'old', stepId: step._id });
  const older = await ProjectTask.create({ title: 'older', stepId: step._id });
  await ProjectTask.collection.updateOne({ _id: older._id }, { $set: { createdAt: new Date('2020-01-01') } });
  await Promise.all([as('owner', 'get', ''), as('owner', 'get', `${project._id}`), as('member', 'get', '')]);
  const list = (await as('owner', 'get', `${project._id}`)).body.steps[0].tasks;
  const numbers = Object.fromEntries(list.map((task) => [task.title, task.number]));
  expect(numbers.older).toBeLessThan(numbers.old);
  const again = (await as('member', 'get', '')).body[0].steps[0].tasks;
  expect(Object.fromEntries(again.map((task) => [task.title, task.number]))).toEqual(numbers);
  expect(String((await ProjectTask.findById(old._id)).updatedAt)).toBe(String(old.updatedAt));
});

test('a task cannot be dragged into PR Raised without a pull request', async () => {
  const task = await newTask('owner', { title: 'A' });
  expect((await as('owner', 'put', taskPath(task), { status: 'PR Raised' })).status).toBe(400);
  await ProjectTask.updateOne({ _id: task.id }, { githubPrNumber: 4 });
  expect((await as('owner', 'put', taskPath(task), { status: 'PR Raised' })).status).toBe(200);
});

describe('assigning', () => {
  test('the owner can bring in a team mate, who then sees the project', async () => {
    const task = await newTask('owner', { title: 'A', assignedTo: 'mate', assignedToName: 'Fake name' });
    expect(task.assignedToName).toBe('mate');
    expect((await Project.findById(project._id)).team).toContain('mate');
    expect((await as('mate', 'get', `${project._id}`)).status).toBe(200);
    expect(await inbox('mate')).toEqual([expect.objectContaining({ type: 'task-assigned', link: `/dashboard/tasks?task=${task.id}` })]);
  });
  test('a member cannot let someone new into the project', async () => {
    const task = await newTask('member', { title: 'A' });
    expect((await as('member', 'put', taskPath(task), { assignedTo: 'mate' })).status).toBe(400);
    expect((await as('member', 'put', taskPath(task), { assignedTo: 'owner' })).status).toBe(200);
  });
  test('nobody can assign to a stranger', async () => {
    const res = await as('owner', 'post', `${project._id}/quick-task`, { title: 'A', assignedTo: 'stranger' });
    expect(res.status).toBe(400);
    expect(await ProjectTask.countDocuments()).toBe(0);
  });
  test('the list offers project people first, and team mates only to the owner', async () => {
    const forOwner = (await as('owner', 'get', `${project._id}/assignees`)).body;
    expect(forOwner.map((person) => [person.uid, person.inProject])).toEqual([['member', true], ['owner', true], ['mate', false]]);
    const forMember = (await as('member', 'get', `${project._id}/assignees`)).body;
    expect(forMember.map((person) => person.uid)).toEqual(['member', 'owner']);
  });
  test('a task can be unassigned', async () => {
    const task = await newTask('owner', { title: 'A', assignedTo: 'member' });
    await as('owner', 'put', taskPath(task), { assignedTo: null });
    expect(await ProjectTask.findById(task.id).lean()).toMatchObject({ assignedTo: null, assignedToName: null });
  });
});

describe('comments', () => {
  test('are stored, counted and announced to the people involved', async () => {
    const task = await newTask('owner', { title: 'A', assignedTo: 'member' });
    const res = await as('member', 'post', `${project._id}/tasks/${task.id}/comments`, { text: ' Done soon ' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ text: 'Done soon', authorName: 'member' });
    expect((await ProjectTask.findById(task.id)).commentCount).toBe(1);
    expect((await inbox('owner')).map((n) => n.type)).toEqual(['task-comment']);
    expect((await inbox('member')).filter((n) => n.type === 'task-comment')).toHaveLength(0);
  });
  test('outsiders can neither read nor write them', async () => {
    const task = await newTask('owner', { title: 'A' });
    expect((await as('stranger', 'get', `${project._id}/tasks/${task.id}/comments`)).status).toBe(403);
    expect((await as('stranger', 'post', `${project._id}/tasks/${task.id}/comments`, { text: 'hi' })).status).toBe(403);
  });
  test('cannot be reached through another project the person belongs to', async () => {
    const task = await newTask('owner', { title: 'secret' });
    const owner = await User.findOne({ uid: 'stranger' });
    const own = await Project.create({ name: 'S', description: 'd', ownerId: owner._id, ownerUid: 'stranger', team: [] });
    expect((await as('stranger', 'get', `${own._id}/tasks/${task.id}/comments`)).status).toBe(404);
  });
  test('only the author or the owner can delete one; deleting the task deletes them all', async () => {
    const task = await newTask('owner', { title: 'A' });
    const comment = (await as('owner', 'post', `${project._id}/tasks/${task.id}/comments`, { text: 'x' })).body;
    const path = `${project._id}/tasks/${task.id}/comments/${comment.id}`;
    expect((await as('member', 'delete', path)).status).toBe(403);
    expect((await as('owner', 'delete', taskPath(task))).status).toBe(200);
    expect(await TaskComment.countDocuments()).toBe(0);
  });
});

test('subtasks: two people ticking different items at once keep both ticks', async () => {
  const task = await newTask('owner', { title: 'A' });
  const base = `${project._id}/tasks/${task.id}/subtasks`;
  await as('owner', 'post', base, { title: 'one' });
  const { subtasks } = (await as('member', 'post', base, { title: 'two' })).body;
  await Promise.all([
    as('owner', 'patch', `${base}/${subtasks[0]._id}`, { done: true }),
    as('member', 'patch', `${base}/${subtasks[1]._id}`, { done: true }),
  ]);
  expect((await ProjectTask.findById(task.id)).subtasks.map((item) => item.done)).toEqual([true, true]);
  await as('owner', 'delete', `${base}/${subtasks[0]._id}`);
  expect((await ProjectTask.findById(task.id)).subtasks.map((item) => item.title)).toEqual(['two']);
});

test('search finds a task by its number', async () => {
  await newTask('owner', { title: 'first' });
  await newTask('owner', { title: 'second' });
  const res = await as('member', 'get', 'tasks/search?query=TASK-2');
  expect(res.body.map((task) => task.title)).toEqual(['second']);
});
