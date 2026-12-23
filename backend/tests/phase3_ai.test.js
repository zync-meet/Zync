/** Phase 3: the AI client, reading a repository, architecture, chat and task ideas. */
const express = require('express');
const request = require('supertest');

const NAMES = ['GROQ_API_KEY', 'GEMINI_API_KEY', 'GEMINI_API_KEY_SECONDARY', 'KILO_CODE_GATEWAY_URL', 'KILO_CODE_GATEWAY_API_KEY', 'KILO_CODE_GATEWAY_MODEL'];
const mockRequest = jest.fn();
const mockProject = { value: null };
const mockSaved = jest.fn(async () => ({}));
const lean = (value) => ({ lean: async () => value, select() { return this; }, sort() { return this; } });

jest.mock('axios');
jest.mock('../utils/githubInstallation', () => ({ getInstallationOctokit: jest.fn(async () => ({ request: mockRequest })) }));
jest.mock('../middleware/authMiddleware', () => (req, _res, next) => {
  req.user = { uid: 'ana' };
  next();
});
jest.mock('../models/Project', () => ({ updateOne: (...args) => mockSaved(...args) }));
jest.mock('../models/Step', () => ({ find: jest.fn() }));
jest.mock('../models/ProjectTask', () => ({ find: jest.fn() }));
jest.mock('../services/taskService', () => ({
  loadProjectAsMember: jest.fn(async () => mockProject.value),
  invalidateProject: jest.fn(async () => {}),
  defaultStep: jest.fn(async () => ({})),
}));
jest.mock('../services/usageService', () => ({
  checkAndReserveGen: jest.fn(async () => ({ ok: true, key: 'k', limit: 4 })),
  refundGen: jest.fn(async () => {}),
  reserveSuggestion: jest.fn(async () => true),
  chatThrottle: jest.fn(async () => 0),
}));
jest.mock('../utils/projectHelper', () => ({ getProjectWithSteps: jest.fn(async () => ({ id: 'p' })) }));

const axios = require('axios');
const ProjectTask = require('../models/ProjectTask');
const Step = require('../models/Step');
const { askAi, parseJson } = require('../services/aiClient');
const { applyChanges } = require('../services/architectureService');
const { chooseFiles } = require('../services/repoReader');
const { refundGen } = require('../services/usageService');

const app = express();
app.use(express.json());
app.use('/projects', require('../routes/projectAiRoutes'));
app.use('/agent', require('../routes/architectureAgentRoutes'));

const answer = (value, finish = 'stop') => ({
  data: { choices: [{ finish_reason: finish, message: { content: typeof value === 'string' ? value : JSON.stringify(value) } }] },
});
const PLAN = { highLevel: "It's a shop", frontend: { pages: ['Home', 'home', 'N/A'] }, backend: {}, database: {}, integrations: ['React'] };
const base = { system: 's', prompt: 'p', schema: {} };

beforeEach(() => {
  jest.clearAllMocks();
  axios.post.mockReset();
  NAMES.forEach((name) => delete process.env[name]);
  process.env.GROQ_API_KEY = 'k';
  mockProject.value = { _id: 'p', name: 'Shop', githubRepoOwner: 'ana', githubRepoName: 'shop', ownerUid: 'ana' };
});

describe('the AI client', () => {
  test('reads JSON in a code block and leaves apostrophes alone', () => {
    expect(parseJson('Here:\n```json\n{"a": "it\'s",}\n```')).toEqual({ a: "it's" });
    expect(() => parseJson('sorry')).toThrow(/could not use/);
  });

  test('goes on to the next service, and refuses an answer that was cut off', async () => {
    process.env.GEMINI_API_KEY = 'g';
    axios.post.mockResolvedValueOnce(answer({ a: 1 }, 'length')).mockResolvedValueOnce(answer({ a: 2 }));
    await expect(askAi(base)).resolves.toEqual({ a: 2 });
  });

  test('private code never goes to a service that may keep it', async () => {
    delete process.env.GROQ_API_KEY;
    process.env.GEMINI_API_KEY = 'g';
    process.env.KILO_CODE_GATEWAY_URL = 'http://kilo';
    process.env.KILO_CODE_GATEWAY_API_KEY = 'k';
    await expect(askAi({ ...base, privateData: true })).rejects.toThrow(/GROQ_API_KEY/);
    expect(axios.post).not.toHaveBeenCalled();
  });

  test('says when it is not set up or busy', async () => {
    axios.post.mockRejectedValue({ response: { status: 429 }, message: 'x' });
    await expect(askAi(base)).rejects.toThrow(/busy/);
    delete process.env.GROQ_API_KEY;
    await expect(askAi(base)).rejects.toThrow(/not set up/);
  });
});

describe('architecture from the code', () => {
  const file = (path, size = 100) => ({ path, type: 'blob', size, sha: path });
  const github = (tree) =>
    mockRequest.mockImplementation(async (route, options) => {
      if (route.includes('/trees/')) return { data: { sha: 'tree1', tree } };
      if (route.includes('/blobs/')) {
        const text = `code of ${options.file_sha} key=${'gsk_'}${'x'.repeat(30)}`;
        return { data: { content: Buffer.from(text).toString('base64') } };
      }
      return { data: { default_branch: 'main', private: true } };
    });

  test('picks telling files and never secrets, tests or built files', () => {
    const chosen = chooseFiles(['src/x.ts', '.env', '.env.local', 'dist/a.js', 'a.test.js', 'server.pem', 'config/secrets.js', 'package.json', 'README.md', 'models/User.js'].map((path) => file(path)));
    expect(chosen.map((item) => item.path)).toEqual(['README.md', 'package.json', 'models/User.js', 'src/x.ts']);
  });

  test('sends the real files, without keys, and saves where the answer came from', async () => {
    github([file('package.json'), file('server.js')]);
    axios.post.mockResolvedValue(answer(PLAN));
    await request(app).post('/projects/p/analyze-architecture').expect(200);
    const sent = JSON.stringify(axios.post.mock.calls[0][1]);
    expect(sent).toContain('code of server.js');
    expect(sent).not.toContain('gsk_');
    expect(mockSaved.mock.calls[0][1].$set.architecture).toMatchObject({
      highLevel: "It's a shop", frontend: { pages: ['Home'] }, source: { kind: 'code', branch: 'main', files: 2, private: true },
    });
  });

  test('a failure is an error: nothing is saved and the run is given back', async () => {
    github([file('server.js')]);
    axios.post.mockRejectedValue(new Error('down'));
    const res = await request(app).post('/projects/p/analyze-architecture');
    expect(res.status).toBe(503);
    expect(res.body.message).toMatch(/did not answer/);
    expect(mockSaved).not.toHaveBeenCalled();
    expect(refundGen).toHaveBeenCalled();
  });

  test('an unreadable or empty repository gives a clear message without asking the AI', async () => {
    mockRequest.mockRejectedValue({ status: 404 });
    expect((await request(app).post('/projects/p/analyze-architecture')).body.message).toMatch(/cannot read ana\/shop/);
    github([]);
    expect((await request(app).post('/projects/p/analyze-architecture')).body.message).toMatch(/no code/);
    expect(axios.post).not.toHaveBeenCalled();
  });
});

describe('chat and diagram changes', () => {
  const architecture = { highLevel: 'x', backend: { services: ['Mail'] }, integrations: ['React'] };

  test('only changes that fit are kept', () => {
    const { architecture: next, applied } = applyChanges(architecture, [
      { action: 'add', kind: 'service', name: 'Cache' },
      { action: 'add', kind: 'service', name: 'mail' },
      { action: 'remove', kind: 'technology', name: 'react' },
      { action: 'replace', kind: 'service', name: 'Mail', newName: 'Email' },
      { action: 'add', kind: 'constructor', name: 'x' },
    ]);
    expect(applied).toHaveLength(3);
    expect(next).toMatchObject({ backend: { services: ['Email', 'Cache'] }, integrations: [] });
    expect(architecture.backend.services).toEqual(['Mail']);
  });

  test('the chat suggests, and only an accepted change is saved', async () => {
    mockProject.value.architecture = architecture;
    axios.post.mockResolvedValue(answer({ reply: 'Add a cache.', changes: [{ action: 'add', kind: 'service', name: 'Cache', newName: '' }] }));
    const { body } = await request(app).post('/agent/chat').send({ projectId: 'p', message: 'faster?' }).expect(200);
    expect(body).toEqual({ reply: 'Add a cache.', changes: [{ action: 'add', kind: 'service', name: 'Cache' }] });
    expect(mockSaved).not.toHaveBeenCalled();
    await request(app).post('/projects/p/architecture/changes').send({ changes: body.changes }).expect(200);
    expect(mockSaved).toHaveBeenCalledTimes(1);
  });

  test('a failure is an error, not a made-up reply', async () => {
    axios.post.mockRejectedValue(new Error('down'));
    const res = await request(app).post('/agent/chat').send({ projectId: 'p', message: 'hi' });
    expect(res.status).toBe(503);
    expect(res.body.reply).toBeUndefined();
  });
});

test('task ideas are cleaned, not repeated, and not saved', async () => {
  Step.find.mockReturnValue(lean([{ _id: 's1', title: 'Backlog' }, { _id: 's2', title: 'Build' }]));
  ProjectTask.find.mockReturnValue(lean([{ title: 'Add login', status: 'Ready' }]));
  axios.post.mockResolvedValue(answer({
    tasks: [
      { title: 'add LOGIN', description: '', priority: 'High', step: 'Build' },
      { title: 'Add cart', description: 'd', priority: 'Huge', step: 'build' },
      { title: 'Add search', description: '', priority: 'Low', step: '?' },
    ],
  }));
  const { body } = await request(app).post('/projects/p/task-suggestions').send({ focus: 'shop' }).expect(200);
  expect(body.suggestions).toMatchObject([
    { title: 'Add cart', priority: null, stepId: 's2' },
    { title: 'Add search', priority: 'Low', stepId: 's1' },
  ]);
  expect(mockSaved).not.toHaveBeenCalled();
});
