/**
 * Regression tests for the previously-open issues:
 *  1. /api/sessions/batch only exposes self + teammates, with caps
 *  2. array updates are atomic ($push/$pull/$addToSet), not read-modify-write
 *  3. project broadcasts are scoped to owner/team, not global io.emit
 *  4. legacy GitHub webhook: 202 fast, de-duplicated, scoped to linked project,
 *     LLM only used when the cheap parser finds nothing
 */
const request = require('supertest');
const express = require('express');

const mockSession = { find: jest.fn() };
const mockTeam = { find: jest.fn(), updateMany: jest.fn(async () => ({})) };
const mockUser = {
  findOne: jest.fn(),
  updateOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
};
const mockTask = { findOne: jest.fn(), updateOne: jest.fn(async () => ({})) };
const mockStep = { find: jest.fn() };
const mockSessionInsert = jest.fn(async () => ({}));
const mockFindLinkedProject = jest.fn();
const mockAnalyzeCommit = jest.fn();

jest.mock('../models/Session', () => ({ find: (...a) => mockSession.find(...a), insertMany: (...a) => mockSessionInsert(...a) }));
jest.mock('../models/Team', () => ({ find: (...a) => mockTeam.find(...a), updateMany: (...a) => mockTeam.updateMany(...a) }));
jest.mock('../models/User', () => ({
  findOne: (...a) => mockUser.findOne(...a),
  updateOne: (...a) => mockUser.updateOne(...a),
  findOneAndUpdate: (...a) => mockUser.findOneAndUpdate(...a),
  find: jest.fn(() => ({ select: () => ({ lean: async () => [] }) })),
  create: jest.fn(),
  deleteOne: jest.fn(),
}));
jest.mock('../models/Project', () => ({ find: jest.fn(async () => []) }));
jest.mock('../models/ProjectTask', () => ({ findOne: (...a) => mockTask.findOne(...a), updateOne: (...a) => mockTask.updateOne(...a) }));
jest.mock('../models/Step', () => ({ find: (...a) => mockStep.find(...a) }));
jest.mock('../middleware/authMiddleware', () =>
  jest.fn((req, res, next) => {
    const h = req.headers.authorization;
    if (h && h.startsWith('Bearer ')) {
      req.user = { uid: h.split(' ')[1], email: 'x@test.com' };
      return next();
    }
    return res.status(401).json({ message: 'Unauthorized' });
  })
);
jest.mock('../middleware/verifyGithub', () => (req, res, next) => next());
jest.mock('../services/githubWebhookWorker', () => ({ findLinkedProject: (...a) => mockFindLinkedProject(...a) }));
jest.mock('../utils/commitAnalysisService', () => ({
  ...jest.requireActual('../utils/commitAnalysisService'),
  analyzeCommit: (...a) => mockAnalyzeCommit(...a),
}));
jest.mock('../utils/projectHelper', () => ({
  getProjectWithSteps: jest.fn(async (id) => ({ id: String(id), ownerUid: 'owner', team: ['mate'] })),
}));
jest.mock('../utils/normalize', () => ({ normalizeDoc: (d) => d, normalizeDocs: (d) => d }));
jest.mock('../utils/encryption', () => ({ encrypt: (v) => v, decrypt: (v) => v }));
jest.mock('../utils/regexUtils', () => ({ escapeRegExp: (v) => v }));
jest.mock('../services/mailer', () => ({ sendZyncEmail: jest.fn(async () => ({})) }));
jest.mock('../services/sheetLogger', () => ({ appendRow: jest.fn(async () => {}) }));
jest.mock('../utils/emailTemplates', () => ({
  getNewUserRegistrationTemplate: jest.fn(() => ''),
  getPhoneVerificationEmailHtml: jest.fn(() => ''),
  getChatRequestEmailHtml: jest.fn(() => ''),
  getAccountDeletionCodeEmailHtml: jest.fn(() => ''),
}));
jest.mock('../services/cloudinaryService', () => ({ deleteCloudinaryAsset: jest.fn(async () => {}) }));
jest.mock('../services/geoService', () => ({ resolveIp: jest.fn(async () => null) }));

const sessionChain = (rows) => ({ sort: () => ({ limit: () => ({ lean: async () => rows }) }) });
const leanChain = (v) => ({ lean: async () => v });
const AUTH = { Authorization: 'Bearer alice' };

beforeEach(() => {
  jest.clearAllMocks();
  mockTeam.find.mockReturnValue({ select: () => ({ lean: async () => [{ members: ['alice', 'bob'] }] }) });
});

describe('POST /api/sessions/batch authorization', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/sessions', require('../routes/sessionRoutes'));

  test('only self + teammates are queried; strangers are dropped', async () => {
    mockSession.find.mockReturnValue(sessionChain([{ userId: 'bob' }]));
    const res = await request(app).post('/api/sessions/batch').set(AUTH).send({ userIds: ['alice', 'bob', 'mallory-victim'] });
    expect(res.status).toBe(200);
    const [query] = mockSession.find.mock.calls[0];
    expect(query.userId.$in.sort()).toEqual(['alice', 'bob']);
  });

  test('requesting only strangers returns [] without touching sessions', async () => {
    const res = await request(app).post('/api/sessions/batch').set(AUTH).send({ userIds: ['victim1', 'victim2'] });
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
    expect(mockSession.find).not.toHaveBeenCalled();
  });

  test('too many ids / non-string ids are rejected', async () => {
    let res = await request(app).post('/api/sessions/batch').set(AUTH).send({ userIds: Array.from({ length: 101 }, (_, i) => `u${i}`) });
    expect(res.status).toBe(400);
    res = await request(app).post('/api/sessions/batch').set(AUTH).send({ userIds: [{ $ne: 'x' }] });
    expect(res.status).toBe(400);
  });
});

describe('atomic array updates in user routes', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/users', require('../routes/userRoutes'));

  test('close-friends toggle: removes atomically with $pull when present', async () => {
    mockUser.updateOne.mockResolvedValueOnce({ modifiedCount: 1 });
    const res = await request(app).post('/api/users/close-friends/toggle').set(AUTH).send({ friendId: 'bob' });
    expect(res.status).toBe(200);
    expect(res.body.isCloseFriend).toBe(false);
    expect(mockUser.updateOne.mock.calls[0][1]).toEqual({ $pull: { closeFriends: 'bob' } });
  });

  test('close-friends toggle: adds atomically with $addToSet when absent', async () => {
    mockUser.updateOne.mockResolvedValueOnce({ modifiedCount: 0 }).mockResolvedValueOnce({ matchedCount: 1 });
    const res = await request(app).post('/api/users/close-friends/toggle').set(AUTH).send({ friendId: 'bob' });
    expect(res.body.isCloseFriend).toBe(true);
    expect(mockUser.updateOne.mock.calls[1][1]).toEqual({ $addToSet: { closeFriends: 'bob' } });
  });

  test('close-friends toggle rejects non-string friendId', async () => {
    const res = await request(app).post('/api/users/close-friends/toggle').set(AUTH).send({ friendId: { $ne: 1 } });
    expect(res.status).toBe(400);
  });

  test('chat-request send uses $push guarded against duplicates; duplicate -> 400', async () => {
    mockUser.findOne
      .mockReturnValueOnce(leanChain({ uid: 'alice', displayName: 'A', email: 'a@x.com' }))
      .mockReturnValueOnce(leanChain({ uid: 'bob', email: 'b@x.com', chatRequests: [] }));
    mockUser.updateOne.mockResolvedValueOnce({ matchedCount: 0 }); // a pending request already exists
    const res = await request(app).post('/api/users/chat-request').set(AUTH).send({ recipientId: 'bob', message: 'hi' });
    expect(res.status).toBe(400);
    const [filter, update] = mockUser.updateOne.mock.calls[0];
    expect(update.$push.chatRequests.senderId).toBe('alice');
    expect(filter.chatRequests.$not.$elemMatch).toEqual({ senderId: 'alice', status: 'pending' });
  });
});

describe('scoped project broadcasts', () => {
  const { projectAudience, emitToProjectMembers } = require('../utils/projectBroadcast');

  test('audience = unique owner + team (+extras), invalid values dropped', () => {
    expect(projectAudience({ ownerUid: 'o', team: ['a', 'o', null, ''] }, ['x', 'a'])).toEqual(['o', 'a', 'x']);
  });

  test('emits only to the audience rooms, never globally', () => {
    const emit = jest.fn();
    const io = { to: jest.fn(() => ({ emit })), emit: jest.fn() };
    const n = emitToProjectMembers(io, { ownerUid: 'o', team: ['a'] }, 'projectUpdate', { p: 1 });
    expect(n).toBe(2);
    expect(io.to).toHaveBeenCalledWith(['o', 'a']);
    expect(emit).toHaveBeenCalledWith('projectUpdate', { p: 1 });
    expect(io.emit).not.toHaveBeenCalled();
  });

  test('nothing is sent when there is no audience or no io', () => {
    const io = { to: jest.fn(() => ({ emit: jest.fn() })) };
    expect(emitToProjectMembers(io, {}, 'e', {})).toBe(0);
    expect(io.to).not.toHaveBeenCalled();
    expect(emitToProjectMembers(null, { ownerUid: 'o' }, 'e', {})).toBe(0);
  });
});

describe('legacy GitHub webhook (/api/webhooks/github)', () => {
  const buildApp = () => {
    const emit = jest.fn();
    const io = { to: jest.fn(() => ({ emit })), emit: jest.fn() };
    const app = express();
    app.use(express.json());
    app.set('io', io);
    const router = require('../routes/webhookRoutes');
    router.__resetDeliveries();
    app.use('/api/webhooks', router);
    return { app, io, emit };
  };
  const push = (message, extra = {}) => ({
    repository: { full_name: 'o/r', id: 1 },
    sender: { login: 'dev' },
    commits: [{ id: 'c1', message, url: 'u', timestamp: new Date().toISOString() }],
    ...extra,
  });
  const settle = () => new Promise((r) => setTimeout(r, 60));

  beforeEach(() => {
    mockFindLinkedProject.mockResolvedValue({ _id: 'p1', name: 'P', ownerUid: 'owner', team: ['mate'] });
    mockStep.find.mockReturnValue({ select: () => ({ lean: async () => [{ _id: 's1' }, { _id: 's2' }] }) });
    mockTask.findOne.mockReturnValue(leanChain({ _id: 't1', stepId: 's1', displayId: 'TASK-12', status: 'To Do', title: 'T' }));
  });

  test('responds 202 immediately and applies the commit scoped to the project steps', async () => {
    const { app, io } = buildApp();
    const res = await request(app).post('/api/webhooks/github').set('x-github-event', 'push').set('x-github-delivery', 'd1').send(push('fix TASK-12 done'));
    expect(res.status).toBe(202);
    await settle();
    // lookups are restricted to the linked project's steps
    const [query] = mockTask.findOne.mock.calls[0];
    expect(query.stepId).toEqual({ $in: ['s1', 's2'] });
    expect(mockTask.updateOne).toHaveBeenCalledTimes(1);
    // only owner/team are notified
    expect(io.to).toHaveBeenCalledWith(['owner', 'mate']);
    expect(io.emit).not.toHaveBeenCalled();
  });

  test('the LLM is NOT called when the cheap parser finds a task id', async () => {
    const { app } = buildApp();
    await request(app).post('/api/webhooks/github').set('x-github-event', 'push').set('x-github-delivery', 'd2').send(push('implement TASK-12'));
    await settle();
    expect(mockAnalyzeCommit).not.toHaveBeenCalled();
  });

  test('the LLM is used as a fallback only when nothing else matches', async () => {
    mockAnalyzeCommit.mockResolvedValue({ found: false, id: null });
    mockTask.findOne.mockReturnValue(leanChain(null));
    const { app } = buildApp();
    await request(app).post('/api/webhooks/github').set('x-github-event', 'push').set('x-github-delivery', 'd3').send(push('refactor the thing'));
    await settle();
    expect(mockAnalyzeCommit).toHaveBeenCalledTimes(1);
    expect(mockTask.updateOne).not.toHaveBeenCalled();
  });

  test('a redelivered (duplicate) delivery id is ignored', async () => {
    const { app } = buildApp();
    await request(app).post('/api/webhooks/github').set('x-github-event', 'push').set('x-github-delivery', 'dup').send(push('TASK-12'));
    await settle();
    mockTask.updateOne.mockClear();
    const again = await request(app).post('/api/webhooks/github').set('x-github-event', 'push').set('x-github-delivery', 'dup').send(push('TASK-12'));
    expect(again.status).toBe(200);
    expect(again.body.message).toMatch(/duplicate/i);
    await settle();
    expect(mockTask.updateOne).not.toHaveBeenCalled();
  });

  test('pushes for a repository with no linked project change nothing', async () => {
    mockFindLinkedProject.mockResolvedValue(null);
    const { app } = buildApp();
    const res = await request(app).post('/api/webhooks/github').set('x-github-event', 'push').set('x-github-delivery', 'd5').send(push('TASK-12'));
    expect(res.status).toBe(202);
    await settle();
    expect(mockTask.findOne).not.toHaveBeenCalled();
    expect(mockTask.updateOne).not.toHaveBeenCalled();
  });

  test('non-push events are ignored with 200', async () => {
    const { app } = buildApp();
    const res = await request(app).post('/api/webhooks/github').set('x-github-event', 'issues').send({});
    expect(res.status).toBe(200);
  });
});
