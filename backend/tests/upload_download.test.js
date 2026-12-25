const request = require('supertest');
const express = require('express');
const sharp = require('sharp');

jest.mock('../middleware/authMiddleware', () => (req, res, next) => {
  const uid = req.headers.authorization?.split(' ')[1];
  if (!uid) return res.status(401).json({ message: 'Unauthorized' });
  req.user = { uid };
  return next();
});
jest.mock('../models/User', () => ({ findOne: jest.fn(), updateOne: jest.fn() }));
jest.mock('../models/Team', () => ({ findById: jest.fn(), updateOne: jest.fn() }));
jest.mock('../services/teamActivity', () => ({ recordActivity: jest.fn() }));
jest.mock('../services/cloudinaryService', () => ({ deleteCloudinaryAsset: jest.fn(), uploadImageBuffer: jest.fn() }));
jest.mock('../utils/redisClient', () => ({ isAvailable: () => false, getRedisClient: () => null }));

const User = require('../models/User');
const Team = require('../models/Team');
const { deleteCloudinaryAsset, uploadImageBuffer } = require('../services/cloudinaryService');

const app = express();
app.use('/api/upload', require('../routes/uploadRoutes'));

const TEAM = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const send = (path, file, type = 'image/png') =>
  request(app).post(`/api/upload${path}`).set('Authorization', 'Bearer ana').attach('file', file, { filename: 'a', contentType: type });
let photo;

beforeAll(async () => {
  photo = await sharp({ create: { width: 900, height: 300, channels: 3, background: 'red' } }).png().toBuffer();
});
beforeEach(() => {
  jest.clearAllMocks();
  User.findOne.mockReturnValue({ select: () => ({ lean: async () => ({ photoURL: 'https://res.cloudinary.com/old' }) }) });
  Team.findById.mockReturnValue({ lean: async () => ({ _id: TEAM, ownerId: 'olga', members: ['olga', 'ana'], admins: [] }) });
  uploadImageBuffer.mockResolvedValue({ secure_url: 'https://res.cloudinary.com/new' });
});

test('files: a login is needed, and only real file ids are looked up', async () => {
  expect((await request(app).get('/api/upload/files/a.png')).status).toBe(401);
  for (const name of ['..%2F.env', 'evil.html', `${'a'.repeat(32)}.png`]) {
    expect((await request(app).get(`/api/upload/files/${name}`).set('Authorization', 'Bearer ana')).status).toBe(400);
  }
});

test('a new photo is small and square, and replaces the old one', async () => {
  const res = await send('/profile-photo', photo);
  expect(res.body).toEqual({ photoURL: 'https://res.cloudinary.com/new' });
  const { width, height, format } = await sharp(uploadImageBuffer.mock.calls[0][0]).metadata();
  expect({ width, height, format }).toEqual({ width: 500, height: 500, format: 'webp' });
  expect(User.updateOne).toHaveBeenCalledWith({ uid: 'ana' }, { $set: { photoURL: 'https://res.cloudinary.com/new' } });
  expect(deleteCloudinaryAsset).toHaveBeenCalledWith('https://res.cloudinary.com/old');
});

test('the old photo stays when the new one cannot be saved', async () => {
  uploadImageBuffer.mockRejectedValue(new Error('down'));
  expect((await send('/profile-photo', photo)).status).toBe(500);
  expect(User.updateOne).not.toHaveBeenCalled();
  expect(deleteCloudinaryAsset).not.toHaveBeenCalled();
});

test('no photo: a web page, a broken picture, something too large', async () => {
  expect((await send('/profile-photo', Buffer.from('<svg/>'), 'image/svg+xml')).status).toBe(400);
  expect((await send('/profile-photo', Buffer.from('nonsense'))).body.message).toMatch(/cannot be read/);
  expect((await send('/profile-photo', Buffer.alloc(11 * 1024 * 1024))).status).toBe(413);
  expect(uploadImageBuffer).not.toHaveBeenCalled();
});

test('only the owner or an admin changes the photo of a team', async () => {
  expect((await send(`/team-photo/${TEAM}`, photo)).status).toBe(403);
  expect((await send('/team-photo/nonsense', photo)).status).toBe(404);
  expect(Team.updateOne).not.toHaveBeenCalled();
});
