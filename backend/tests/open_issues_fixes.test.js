/**
 * Regression tests for the previously-open issues:
 *  1. /api/sessions/batch only exposes self + teammates, with caps
 *  2. array updates are atomic ($push/$pull/$addToSet), not read-modify-write
 *  3. project broadcasts are scoped to owner/team, not global io.emit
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
