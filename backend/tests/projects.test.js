/** Projects: making, changing, joining and leaving them, their repository and their plan. */
const express = require('express');
const request = require('supertest');
const { useLiveDb } = require('./helpers/liveDb');

jest.setTimeout(30000);
process.env.ENCRYPTION_KEY = 'test-key';

const mockApp = jest.fn();
jest.mock('axios');
jest.mock('../middleware/authMiddleware', () => (req, _res, next) => {
  req.user = { uid: req.headers['x-test-uid'] };
  next();
});
jest.mock('../utils/githubInstallation', () => ({
  getInstallationOctokit: jest.fn(async () => ({ request: (...args) => mockApp(...args) })),
  invalidateInstallationCaches: jest.fn(async () => {}),
}));
jest.mock('../services/googleCalendar', () => ({ syncTask: jest.fn(), removeTasks: jest.fn(async () => {}) }));
jest.mock('../services/architectureService', () => ({ planFromIdea: jest.fn(), describeCode: jest.fn(), applyChanges: jest.fn() }));

const axios = require('axios');
const CryptoJS = require('crypto-js');
const { planFromIdea } = require('../services/architectureService');
const { syncTask } = require('../services/googleCalendar');
const Project = require('../models/Project');
const ProjectTask = require('../models/ProjectTask');
const Step = require('../models/Step');
const User = require('../models/User');

const emit = jest.fn();
const app = express();
app.use(express.json());
app.set('io', { to: (uids) => ({ emit: (event) => emit(event, uids) }) });
app.use('/projects', require('../routes/projectRoutes'));

useLiveDb();
const as = (uid, method, path = '', body = undefined) => request(app)[method](`/projects${path}`).set('x-test-uid', uid).send(body);
const connected = { connected: true, accessToken: CryptoJS.AES.encrypt('her-token', 'test-key').toString(), username: 'olga-gh', installationId: '7' };
let olga;
beforeEach(async () => {
  jest.clearAllMocks();
  mockApp.mockReset();
  axios.mockReset();
  olga = await User.create({ uid: 'olga', email: 'o@t.com', displayName: 'Olga' });
  for (const uid of ['ana', 'stranger']) await User.create({ uid, email: `${uid}@t.com`, displayName: uid });
});
const make = (fields = {}) => Project.create({ name: 'Shop', description: 'Sells tea', ownerId: olga._id, ownerUid: 'olga', team: ['ana'], ...fields });
const connectGitHub = () => User.updateOne({ uid: 'olga' }, { githubIntegration: connected });
const withRepo = { githubRepoOwner: 'olga-gh', githubRepoName: 'shop' };
const refusal = (status, data = {}) => Object.assign(new Error('refused'), { response: { status, data } });

describe('making a project', () => {
  test('needs only a name; no GitHub and no AI', async () => {
    const { status, body } = await as('olga', 'post', '', { name: '  Shop ' });
    expect(status).toBe(201);
    expect(body).toMatchObject({ name: 'Shop', description: '', ownerUid: 'olga', githubRepoName: null });
    expect(body.steps.map((step) => step.title)).toEqual(['Planning', 'Frontend', 'Backend', 'Database', 'Deployment']);
    expect(axios).not.toHaveBeenCalled();
  });

  test.each([
    [{ name: ' ' }, /Give the project a name/],
    [{ name: { $gt: '' } }, /Give the project a name/],
    [{ name: 'x'.repeat(101) }, /up to 100/],
    [{ name: 'Shop', description: 'x'.repeat(8001) }, /up to 8000/],
    [{ name: 'Shop', githubRepoName: '../secrets', githubRepoOwner: 'olga-gh' }, /Choose a GitHub repository/],
    [{ name: 'Shop', githubRepoName: 'shop' }, /Choose a GitHub repository/],
  ])('refuses %j', async (input, message) => {
    const { status, body } = await as('olga', 'post', '', input);
    expect(status).toBe(400);
    expect(body.message).toMatch(message);
    expect(await Project.countDocuments()).toBe(0);
  });

  test('the same repository cannot be added twice', async () => {
    expect((await as('olga', 'post', '', { name: 'Shop', ...withRepo })).status).toBe(201);
    const { status, body } = await as('olga', 'post', '', { name: 'Shop again', ...withRepo });
    expect(status).toBe(409);
    expect(body.message).toMatch(/already one of your projects/);
  });

  test('can make a GitHub repository, private unless asked otherwise', async () => {
    await connectGitHub();
    axios.mockResolvedValue({ data: { id: 5, name: 'My-Shop', owner: { login: 'olga-gh' } } });
    const { status, body } = await as('olga', 'post', '', { name: 'My Shop', description: 'Two\nlines', newRepo: {} });
    expect(status).toBe(201);
    expect(body).toMatchObject({ githubRepoOwner: 'olga-gh', githubRepoName: 'My-Shop', isTrackingActive: true });
    expect(axios.mock.calls[0][0]).toMatchObject({
      method: 'post',
      data: { name: 'My Shop', description: 'Two lines', private: true },
      headers: { Authorization: 'Bearer her-token' },
    });
    expect(axios.mock.calls[1][0].url).toMatch(/installations\/7\/repositories\/5$/);
  });

  test('makes nothing when GitHub refuses, and says why', async () => {
    await connectGitHub();
    axios.mockRejectedValue(refusal(422, { message: 'Validation Failed', errors: [{ message: 'name already exists on this account' }] }));
    const { status, body } = await as('olga', 'post', '', { name: 'Shop', newRepo: {} });
    expect(status).toBe(400);
    expect(body.message).toBe('The GitHub repository was not made. name already exists on this account');
    expect(await Project.countDocuments()).toBe(0);
  });

  test('asks to connect GitHub first', async () => {
    expect((await as('olga', 'post', '', { name: 'Shop', newRepo: {} })).body.message).toBe('Connect your GitHub account first');
  });
});

describe('who may do what', () => {
  test('members see a project, strangers do not', async () => {
    const { _id } = await make();
    expect((await as('ana', 'get', `/${_id}`)).status).toBe(200);
    expect((await as('stranger', 'get', `/${_id}`)).status).toBe(403);
    expect((await as('olga', 'get', '/not-an-id')).status).toBe(404);
    expect((await as('ana', 'get')).body).toHaveLength(1);
    expect((await as('stranger', 'get')).body).toHaveLength(0);
  });

  test('only the owner changes or deletes it, and everyone in it hears of it', async () => {
    const { _id } = await make();
    expect((await as('ana', 'patch', `/${_id}`, { name: 'Mine' })).status).toBe(403);
    expect((await as('ana', 'delete', `/${_id}`)).status).toBe(403);
    expect((await as('olga', 'patch', `/${_id}`, { name: 'Tea shop', ownerUid: 'ana', team: [] })).body).toMatchObject({
      name: 'Tea shop', description: 'Sells tea', ownerUid: 'olga', team: ['ana'],
    });
    expect(emit).toHaveBeenCalledWith('projectUpdate', ['olga', 'ana']);
    expect((await as('olga', 'delete', `/${_id}`)).status).toBe(200);
    expect(await Project.countDocuments()).toBe(0);
  });

  test('a repository can be added later, and taken away', async () => {
    const { _id } = await make();
    expect((await as('olga', 'patch', `/${_id}`, withRepo)).body).toMatchObject({ ...withRepo, isTrackingActive: true });
    expect((await as('olga', 'patch', `/${_id}`, { githubRepoName: null, githubRepoOwner: null })).body).toMatchObject({
      githubRepoName: null, isTrackingActive: false,
    });
  });

  test('the owner removes a member; their open tasks are free again, finished ones keep the name', async () => {
    const { _id } = await make();
    const step = await Step.create({ title: 'Backlog', order: 0, projectId: _id });
    const theirs = { stepId: step._id, assignedTo: 'ana', assignedToName: 'ana', assignedUserIds: ['ana'] };
    const [open, done] = await ProjectTask.create([{ ...theirs, title: 'Open', status: 'Active' }, { ...theirs, title: 'Done', status: 'Done' }]);
    expect((await as('ana', 'delete', `/${_id}/team/olga`)).status).toBe(403);
    expect((await as('olga', 'delete', `/${_id}/team/olga`)).status).toBe(400);
    expect((await as('olga', 'delete', `/${_id}/team/ana`)).status).toBe(200);
    expect(await ProjectTask.findById(open._id).lean()).toMatchObject({ assignedTo: null, assignedToName: null, assignedUserIds: [] });
    expect(await ProjectTask.findById(done._id).lean()).toMatchObject({ assignedTo: null, assignedToName: 'ana' });
    expect(syncTask).toHaveBeenCalledTimes(2);
    expect(emit).toHaveBeenCalledWith('projectUpdate', ['olga', 'ana']);
    expect((await as('ana', 'get', `/${_id}`)).status).toBe(403);
    expect((await as('ana', 'get')).body).toHaveLength(0);
  });

  test('a member can leave', async () => {
    const { _id } = await make();
    expect((await as('stranger', 'delete', `/${_id}/team/ana`)).status).toBe(403);
    expect((await as('ana', 'delete', `/${_id}/team/ana`)).status).toBe(200);
    expect((await Project.findById(_id).lean()).team).toEqual([]);
  });
});

describe('the plan', () => {
  const PLAN = { highLevel: 'A small shop', frontend: { pages: ['Home'] }, backend: {}, database: {}, integrations: ['React'] };

  test('needs a description', async () => {
    const { _id } = await make({ description: '' });
    expect((await as('olga', 'post', `/${_id}/plan`)).body.message).toMatch(/Describe the project first/);
    expect(planFromIdea).not.toHaveBeenCalled();
  });

  test('is saved and says that it is only a plan', async () => {
    planFromIdea.mockResolvedValue(PLAN);
    const { _id } = await make();
    const { status, body } = await as('olga', 'post', `/${_id}/plan`);
    expect(status).toBe(200);
    expect(body.architecture).toMatchObject({ highLevel: 'A small shop', source: { kind: 'idea' } });
    expect(body.warning).toBeUndefined();
    expect(axios).not.toHaveBeenCalled();
  });

  test('is never made up when the AI fails', async () => {
    planFromIdea.mockRejectedValue(Object.assign(new (require('../utils/requestError').RequestError)(503, 'The AI did not answer.')));
    const { _id } = await make();
    const { status, body } = await as('olga', 'post', `/${_id}/plan`);
    expect([status, body.message]).toEqual([503, 'The AI did not answer.']);
    expect((await Project.findById(_id).lean()).architecture).toBeNull();
  });

  const readme = (text) => ({ data: { sha: 'abc', content: Buffer.from(text).toString('base64') } });
  const filesPut = () => axios.mock.calls.map(([call]) => call).filter((call) => call.method === 'put');

  test('goes into a repository that is still new', async () => {
    await connectGitHub();
    planFromIdea.mockResolvedValue(PLAN);
    axios.mockImplementation(async ({ url }) => (url.endsWith('/contents/') ? { data: [{ name: 'README.md' }] } : readme('# shop\nSells tea')));
    const { _id } = await make(withRepo);
    expect((await as('olga', 'post', `/${_id}/plan`)).body.warning).toBeUndefined();
    expect(filesPut().map(({ url }) => url.split('/contents/')[1])).toEqual(['README.md', 'docs/ARCHITECTURE.md', 'docs/TODO.md']);
    const [first, second] = filesPut().map(({ data }) => Buffer.from(data.content, 'base64').toString());
    expect(filesPut()[0].data.sha).toBe('abc');
    expect(first).toContain('A small shop');
    expect(second).toContain('- Home');
    expect(`${first}${second}`).not.toMatch(/undefined|N\/A/);
  });

  test.each([
    ['other files', [{ name: 'README.md' }, { name: 'index.js' }], '# shop'],
    ['a README somebody wrote', [{ name: 'README.md' }], '# shop\n\nHow to run\n\nnpm start'],
  ])('never touches a repository with %s', async (_what, files, text) => {
    await connectGitHub();
    planFromIdea.mockResolvedValue(PLAN);
    axios.mockImplementation(async ({ url }) => (url.endsWith('/contents/') ? { data: files } : readme(text)));
    const { _id } = await make(withRepo);
    expect((await as('olga', 'post', `/${_id}/plan`)).status).toBe(200);
    expect(filesPut()).toEqual([]);
  });

  test('stays saved when GitHub refuses the files', async () => {
    await connectGitHub();
    planFromIdea.mockResolvedValue(PLAN);
    axios.mockRejectedValue(refusal(500, { message: 'Oops' }));
    const { _id } = await make(withRepo);
    const { status, body } = await as('olga', 'post', `/${_id}/plan`);
    expect(status).toBe(200);
    expect(body.warning).toMatch(/The plan is saved, but it was not added to GitHub/);
  });
});

describe('the repository', () => {
  test('shows and changes what GitHub knows about it; only the owner may', async () => {
    const { _id } = await make(withRepo);
    mockApp.mockResolvedValue({ data: { description: 'Tea', homepage: null, topics: ['tea'] } });
    expect((await as('ana', 'get', `/${_id}/repo`)).status).toBe(403);
    expect((await as('olga', 'get', `/${_id}/repo`)).body).toEqual({ description: 'Tea', homepage: '', topics: ['tea'] });
    expect((await as('olga', 'put', `/${_id}/repo`, { description: 'Tea', homepage: 'javascript:alert(1)', topics: [] })).status).toBe(400);
    expect((await as('olga', 'put', `/${_id}/repo`, { topics: ['Not Good'] })).status).toBe(400);
    expect((await as('olga', 'put', `/${_id}/repo`, { description: 'Tea', homepage: 'https://tea.example', topics: ['tea'] })).status).toBe(200);
    expect(mockApp).toHaveBeenLastCalledWith('PUT /repos/{owner}/{repo}/topics', { owner: 'olga-gh', repo: 'shop', names: ['tea'] });
  });

  test('says who has access and invites the others', async () => {
    const { _id } = await make({ ...withRepo, team: ['ana', 'stranger'] });
    await User.updateOne({ uid: 'ana' }, { githubIntegration: { username: 'Ana-GH' } });
    mockApp.mockImplementation(async (route) => ({ data: route.endsWith('/invitations') ? [{ invitee: { login: 'ana-gh' } }] : [{ login: 'olga-gh' }] }));
    expect((await as('olga', 'get', `/${_id}/repo/people`)).body).toEqual({ ana: 'invited', stranger: 'no-github' });
    expect((await as('olga', 'put', `/${_id}/repo/people/ana`)).status).toBe(200);
    expect(mockApp).toHaveBeenLastCalledWith('PUT /repos/{owner}/{repo}/collaborators/{username}', expect.objectContaining({ username: 'Ana-GH' }));
    expect((await as('olga', 'put', `/${_id}/repo/people/stranger`)).body.message).toMatch(/not connected GitHub/);
    expect((await as('olga', 'put', `/${_id}/repo/people/nobody`)).status).toBe(400);
  });

  test('a renamed repository is followed, a deleted one is marked', async () => {
    await connectGitHub();
    const renamed = await make({ ...withRepo, name: 'shop' });
    const gone = await make({ ...withRepo, githubRepoName: 'gone' });
    axios.mockImplementation(async ({ url }) => {
      if (url.endsWith('/gone')) throw refusal(404);
      return { data: { name: 'tea-shop' } };
    });
    expect((await as('olga', 'post', '/sync')).body).toEqual({ changed: true });
    expect(await Project.findById(renamed._id).lean()).toMatchObject({ name: 'tea-shop', githubRepoName: 'tea-shop' });
    expect((await Project.findById(gone._id).lean()).githubDisconnectedAt).toBeInstanceOf(Date);
    expect((await as('ana', 'post', '/sync')).body).toEqual({ changed: false });

    axios.mockRejectedValue(refusal(500));
    expect((await as('olga', 'post', '/sync')).body).toEqual({ changed: false });
    axios.mockImplementation(async ({ url }) => ({ data: { name: url.split('/').pop() } }));
    expect((await as('olga', 'post', '/sync')).body).toEqual({ changed: true });
    expect(await Project.findById(gone._id).lean()).toMatchObject({ name: 'Shop', githubDisconnectedAt: null });
  });
});
