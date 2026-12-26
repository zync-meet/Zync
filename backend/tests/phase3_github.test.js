/** Phase 3: pull requests, commits and Issues, with a real database and a pretend GitHub. */
const express = require('express');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

jest.setTimeout(30000);
process.env.ENCRYPTION_KEY = 'test-key';
for (const name of ['GROQ_API_KEY', 'GEMINI_API_KEY', 'GEMINI_API_KEY_SECONDARY', 'KILO_CODE_GATEWAY_URL']) delete process.env[name];

const mockGithub = { issues: new Map(), repo: {}, calls: [], fail: null, access: null };
const mockRequest = jest.fn(async (route, options) => {
  mockGithub.calls.push([route, options]);
  if (mockGithub.fail) throw Object.assign(new Error('refused'), { status: mockGithub.fail });
  const now = () => new Date(Date.now() + mockGithub.calls.length * 1000).toISOString();
  if (route === 'GET /repos/{owner}/{repo}') return { data: mockGithub.repo };
  if (route.startsWith('GET') && route.endsWith('/issues')) {
    if (options.page > 1) return { data: [] };
    return { data: [...mockGithub.issues.values()].filter((issue) => issue.state === options.state) };
  }
  if (route.startsWith('POST') && route.endsWith('/issues')) {
    const issue = mockIssue({ number: 100, title: options.title, body: options.body, updated_at: now() });
    mockGithub.issues.set(100, issue);
    return { data: issue };
  }
  const issue = mockGithub.issues.get(options.issue_number);
  if (route.startsWith('GET')) return { data: issue };
  if (route.startsWith('PATCH')) {
    const { labels, assignees, ...rest } = options;
    Object.assign(issue, rest, { updated_at: now() });
    if (labels) issue.labels = labels.map((name) => ({ name }));
    if (assignees) issue.assignees = assignees.map((login) => ({ login }));
    return { data: issue };
  }
  return { data: {} };
});
const mockIssue = (fields) => ({
  number: 1, title: 'Issue', body: '', state: 'open', labels: [], assignees: [], user: { login: 'ana-gh' },
  html_url: `https://github.com/ana-gh/web/issues/${fields.number || 1}`, updated_at: '2026-01-01T00:00:00Z', ...fields,
});

jest.mock('../utils/githubInstallation', () => ({
  getInstallationOctokit: jest.fn(async () => ({ request: (...args) => mockRequest(...args) })),
  getInstallationAccess: jest.fn(async () => mockGithub.access),
  persistInstallationId: jest.fn(async () => {}),
  invalidateInstallationCaches: jest.fn(async () => {}),
}));
jest.mock('../middleware/authMiddleware', () => (req, _res, next) => {
  req.user = { uid: req.headers.authorization.split(' ')[1] };
  next();
});
jest.mock('../utils/cache', () => ({ getJson: jest.fn(async () => null), setJson: jest.fn(), invalidate: jest.fn(async () => {}) }));
jest.mock('../services/googleCalendar', () => ({ syncTask: jest.fn(), removeTasks: jest.fn(async () => {}) }));
jest.mock('../services/mailer', () => ({ sendZyncEmail: jest.fn(async () => ({})) }));
jest.mock('axios');
const axios = require('axios');

const Project = require('../models/Project');
const ProjectTask = require('../models/ProjectTask');
const Step = require('../models/Step');
const User = require('../models/User');
const { processGithubWebhookJob } = require('../services/githubWebhookWorker');
const { findTaskRefs } = require('../utils/taskRefs');

const app = express();
app.use(express.json());
app.use('/projects', require('../routes/projectRoutes'));
const as = (uid) => ({ Authorization: `Bearer ${uid}` });

let server;
let project;
let step;
beforeAll(async () => {
  server = await MongoMemoryServer.create();
  await mongoose.connect(server.getUri());
  await ProjectTask.createIndexes();
});
afterAll(async () => {
  await mongoose.disconnect();
  await server.stop();
});
beforeEach(async () => {
  jest.clearAllMocks();
  for (const collection of Object.values(mongoose.connection.collections)) await collection.deleteMany({});
  Object.assign(mockGithub, { issues: new Map(), repo: { default_branch: 'main', has_issues: true }, calls: [], fail: null, access: null });
  const ana = await User.create({ uid: 'ana', email: 'a@x.com', displayName: 'Ana', githubIntegration: { username: 'ana-gh' } });
  await User.create({ uid: 'ben', email: 'b@x.com', displayName: 'Ben', githubIntegration: { username: 'ben-gh' } });
  project = await Project.create({
    name: 'Web', description: 'd', ownerId: ana._id, ownerUid: 'ana', team: ['ben'],
    githubRepoOwner: 'ana-gh', githubRepoName: 'web', taskCounter: 50,
  });
  step = await Step.create({ title: 'Backlog', order: 0, projectId: project._id });
});

const seed = (fields = {}) => ProjectTask.create({ title: 'Login page', status: 'Ready', stepId: step._id, number: 12, ...fields });
const reload = (task) => ProjectTask.findById(task._id).lean();
const send = (event, payload) =>
  processGithubWebhookJob({
    event,
    deliveryId: 'd',
    payload: { repository: { full_name: 'ana-gh/web', default_branch: 'main', private: true }, sender: { login: 'ben-gh' }, ...payload },
  });
const pr = (action, fields = {}) =>
  send('pull_request', {
    action,
    pull_request: { number: 7, state: 'open', title: 'Login', body: '', head: { ref: 'x' }, html_url: 'https://github.com/ana-gh/web/pull/7', ...fields },
  });
const push = (message, { ref = 'refs/heads/main', id = 'a'.repeat(40) } = {}) => send('push', { ref, commits: [{ id, message }] });
const until = async (check) => {
  for (let i = 0; i < 100; i += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('It never happened');
};

describe('references', () => {
  test('TASK-12 is a task, #12 is an Issue, and only a keyword right before it closes', () => {
    expect(findTaskRefs('Fixes TASK-12, see #4 and closes #5')).toEqual([
      { kind: 'task', number: 12, closes: true },
      { kind: 'issue', number: 4, closes: false },
      { kind: 'issue', number: 5, closes: true },
    ]);
    expect(findTaskRefs('fix the header (TASK-3)')).toEqual([{ kind: 'task', number: 3, closes: false }]);
    expect(findTaskRefs('other/repo#9 SUBTASK-2')).toEqual([]);
  });
});

describe('pull requests', () => {
  test('opened, closed without merging, opened again and merged all move the task', async () => {
    const task = await seed();
    await pr('opened', { title: 'TASK-12 login' });
    expect(await reload(task)).toMatchObject({ status: 'PR Raised', githubPrNumber: 7, githubPrState: 'open' });
    await pr('closed', { merged: false });
    expect(await reload(task)).toMatchObject({ status: 'In Progress', githubPrState: 'closed', merged: false });
    await pr('reopened');
    expect(await reload(task)).toMatchObject({ status: 'PR Raised', githubPrState: 'open' });
    await pr('closed', { merged: true });
    expect(await reload(task)).toMatchObject({ status: 'Done', githubPrState: 'merged', merged: true });
  });

  test('an older pull request does not finish a task that has a newer one', async () => {
    const task = await seed({ status: 'PR Raised', githubPrNumber: 9, githubPrUrl: 'https://github.com/ana-gh/web/pull/9', githubPrState: 'open', githubBranchName: 'b' });
    await pr('closed', { merged: true, head: { ref: 'b' } });
    expect((await reload(task)).status).toBe('PR Raised');
  });

  test('a mention in the text is not enough, and a number in a branch made by Zync means nothing', async () => {
    const mentioned = await seed();
    const own = await seed({ number: 13, githubBranchName: 'task/task-12-follow-up-ab12' });
    await pr('opened', { body: 'Related to TASK-12', head: { ref: 'task/task-12-follow-up-ab12' } });
    expect((await reload(mentioned)).status).toBe('Ready');
    expect((await reload(own)).status).toBe('PR Raised');
  });

  test('a closed pull request does not allow PR Raised by hand', async () => {
    const task = await seed({ githubPrNumber: 7, githubPrState: 'closed' });
    const res = await request(app).put(`/projects/${project._id}/steps/${step._id}/tasks/${task._id}`).set(as('ana')).send({ status: 'PR Raised' });
    expect(res.status).toBe(400);
  });

  test('merging from Zync finishes the task, and only the owner may do it', async () => {
    const task = await seed({ status: 'PR Raised', githubPrNumber: 7 });
    expect((await request(app).post(`/projects/tasks/${task._id}/merge-pr`).set(as('ben'))).status).toBe(403);
    expect((await request(app).post(`/projects/tasks/${task._id}/merge-pr`).set(as('ana'))).status).toBe(200);
    expect(await reload(task)).toMatchObject({ status: 'Done', merged: true });
  });
});

describe('commits', () => {
  test('a task number links the commit and starts the task; "fixes" on the main branch finishes it', async () => {
    const task = await seed();
    await push('TASK-12 add form');
    expect(await reload(task)).toMatchObject({ status: 'In Progress', commits: [{ message: 'TASK-12 add form', matchedBy: 'number' }] });
    await push('Fixes TASK-12', { ref: 'refs/heads/feature', id: 'b'.repeat(40) });
    expect((await reload(task)).status).toBe('In Progress');
    await push('Fixes TASK-12', { id: 'b'.repeat(40) });
    const done = await reload(task);
    expect(done.status).toBe('Done');
    expect(done.commits).toHaveLength(2);
  });

  test('#12 is not task 12', async () => {
    const task = await seed();
    await push('Fixes #12');
    expect(await reload(task)).toMatchObject({ status: 'Ready', commits: [] });
  });

  test('AI links a commit without a number, but never moves the task; the link can be removed', async () => {
    process.env.GROQ_API_KEY = 'k';
    axios.post.mockResolvedValue({ data: { choices: [{ message: { content: '{"matches":[{"commit":0,"task":12},{"commit":5,"task":99}]}' } }] } });
    const task = await seed();
    await push('add the sign in form');
    delete process.env.GROQ_API_KEY;
    expect(await reload(task)).toMatchObject({ status: 'Ready', commits: [{ matchedBy: 'ai' }] });
    await request(app).delete(`/projects/${project._id}/tasks/${task._id}/commits/${'a'.repeat(40)}`).set(as('ben')).expect(200);
    expect((await reload(task)).commits).toEqual([]);
  });

  test('news about a private repository only reaches a project whose owner can open it', async () => {
    await User.create({ uid: 'eve', email: 'e@x.com', githubIntegration: { username: 'eve-gh' } });
    const other = await Project.create({ name: 'Spy', description: 'd', ownerId: new mongoose.Types.ObjectId(), ownerUid: 'eve', githubRepoOwner: 'ana-gh', githubRepoName: 'web' });
    await push('secret plan');
    expect((await Project.findById(other._id).lean()).lastWebhookEventAt).toBeFalsy();
    expect((await Project.findById(project._id).lean()).lastWebhookEventAt).toBeTruthy();
  });

  test('deleting the repository on GitHub keeps the project and its tasks', async () => {
    const task = await seed();
    await send('repository', { action: 'deleted' });
    expect((await Project.findById(project._id).lean()).githubDisconnectedAt).toBeTruthy();
    expect(await reload(task)).toBeTruthy();
  });
});

describe('Issues', () => {
  const sync = (enabled = true, uid = 'ana') => request(app).put(`/projects/${project._id}/issue-sync`).set(as(uid)).send({ enabled });
  const tasks = () => ProjectTask.find().sort({ number: 1 }).lean();
  const update = (task, body) =>
    request(app).put(`/projects/${project._id}/steps/${step._id}/tasks/${task._id}`).set(as('ana')).send(body);
  const issueEvent = (action, fields, extra = {}) =>
    send('issues', { action, issue: { ...mockGithub.issues.get(1), updated_at: new Date(Date.now() + 1e6).toISOString(), ...fields }, ...extra });

  beforeEach(() => mockGithub.issues.set(1, mockIssue({ title: 'Broken link', labels: [{ name: 'bug' }], assignees: [{ login: 'ben-gh' }] })));

  test('only the owner turns it on, and open Issues become tasks once', async () => {
    expect((await sync(true, 'ben')).status).toBe(403);
    mockGithub.issues.set(2, mockIssue({ number: 2, pull_request: {} }));
    const res = await sync();
    expect(res.body).toMatchObject({ enabled: true, added: 1 });
    expect(await tasks()).toMatchObject([
      { title: 'Broken link', number: 51, labels: ['bug'], assignedTo: 'ben', assignedToName: 'Ben', githubIssueNumber: 1, status: 'Ready' },
    ]);
    await request(app).post(`/projects/${project._id}/issue-sync/now`).set(as('ben')).expect(200);
    expect(await tasks()).toHaveLength(1);
  });

  test('says what is wrong when the app has no permission or Issues are off', async () => {
    mockGithub.access = { permissions: { issues: 'read' }, events: [] };
    expect((await sync()).body.message).toMatch(/no permission for Issues/);
    mockGithub.repo.has_issues = false;
    expect((await sync()).body.message).toMatch(/turned off/);
    expect((await Project.findById(project._id).lean()).githubIssueSync).toBe(false);
  });

  test('closing, reopening and editing an Issue changes the task', async () => {
    await sync();
    const [task] = await tasks();
    mockGithub.calls = [];
    await issueEvent('closed', { state: 'closed' });
    expect((await reload(task)).status).toBe('Done');
    await issueEvent('reopened', { title: 'New name', updated_at: new Date(Date.now() + 2e6).toISOString() });
    expect(await reload(task)).toMatchObject({ status: 'Ready', title: 'New name' });
    await issueEvent('closed', { state: 'closed' });
    expect((await reload(task)).status).toBe('Ready');
    expect(mockGithub.calls).toEqual([]);
  });

  test('moving a task to Done closes the Issue, and moving it back opens it', async () => {
    await sync();
    const [task] = await tasks();
    await update(task, { status: 'In Progress' }).expect(200);
    expect(mockGithub.calls.some(([route]) => route.startsWith('PATCH'))).toBe(false);
    await update(task, { status: 'Done' }).expect(200);
    await until(() => mockGithub.issues.get(1).state === 'closed');
    await update(task, { status: 'Active' }).expect(200);
    await until(() => mockGithub.issues.get(1).state === 'open');
    await until(async () => (await reload(task)).githubIssuePending.length === 0);
  });

  test('labels and people Zync cannot show stay on the Issue', async () => {
    const long = 'a label that is much too long for Zync';
    mockGithub.issues.set(1, mockIssue({ labels: [{ name: 'bug' }, { name: long }], assignees: [{ login: 'stranger' }, { login: 'ben-gh' }] }));
    await sync();
    const [task] = await tasks();
    await update(task, { labels: ['ui'], assignedTo: 'ana' }).expect(200);
    await until(() => mockGithub.issues.get(1).labels.some((label) => label.name === 'ui'));
    expect(mockGithub.issues.get(1).labels.map((label) => label.name)).toEqual([long, 'ui']);
    expect(mockGithub.issues.get(1).assignees.map((person) => person.login)).toEqual(['stranger', 'ana-gh']);
  });

  test('a failed change is shown on the task, survives news from GitHub, and can be tried again', async () => {
    await sync();
    const [task] = await tasks();
    mockGithub.fail = 403;
    await update(task, { title: 'Mine' }).expect(200);
    await until(async () => (await reload(task)).githubIssueError);
    await issueEvent('edited', { title: 'Theirs' });
    expect((await reload(task)).title).toBe('Mine');
    mockGithub.fail = null;
    await request(app).post(`/projects/${project._id}/tasks/${task._id}/issue/retry`).set(as('ben')).expect(200);
    expect(mockGithub.issues.get(1).title).toBe('Mine');
    expect(await reload(task)).toMatchObject({ githubIssueError: null, githubIssuePending: [] });
  });

  test('a new Issue becomes a task; a task deleted in Zync does not come back', async () => {
    await sync();
    const other = mockIssue({ number: 3, title: 'Third' });
    mockGithub.issues.set(3, other);
    await Promise.all([send('issues', { action: 'opened', issue: other }), send('issues', { action: 'labeled', issue: other })]);
    expect(await tasks()).toHaveLength(2);
    const third = (await tasks()).find((task) => task.title === 'Third');
    await request(app).delete(`/projects/${project._id}/steps/${step._id}/tasks/${third._id}`).set(as('ana')).expect(200);
    await send('issues', { action: 'edited', issue: { ...other, updated_at: '2030-01-01T00:00:00Z' } });
    await request(app).post(`/projects/${project._id}/issue-sync/now`).set(as('ana')).expect(200);
    expect(await tasks()).toHaveLength(1);
    expect(mockGithub.issues.get(3).state).toBe('open');
  });

  test('a task gets its own Issue only when asked, once, and its "opened" event adds no copy', async () => {
    await sync();
    const task = await seed({ status: 'Done' });
    const url = `/projects/${project._id}/tasks/${task._id}/issue`;
    const [first, , second] = await Promise.all([
      request(app).post(url).set(as('ben')),
      new Promise((resolve) => setTimeout(resolve, 30)).then(() => send('issues', { action: 'opened', issue: mockIssue({ number: 100 }) })),
      request(app).post(url).set(as('ben')),
    ]);
    expect([first.status, second.status].sort()).toEqual([201, 400]);
    await until(() => mockGithub.issues.get(100).state === 'closed');
    expect(await tasks()).toHaveLength(2);
  });

  test('another repository switches the sync off, and only the owner can choose it', async () => {
    await sync();
    const change = (uid) => request(app).patch(`/projects/${project._id}`).set(as(uid)).send({ githubRepoName: 'other' });
    expect((await change('ben')).status).toBe(403);
    expect((await change('ana')).status).toBe(200);
    expect((await Project.findById(project._id).lean()).githubIssueSync).toBe(false);
    expect((await tasks())[0].githubIssueNumber).toBeUndefined();
  });
});
