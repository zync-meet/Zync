const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

jest.setTimeout(30000);

process.env.ENCRYPTION_KEY = 'mock-encryption-key';

jest.mock('../middleware/authMiddleware.js', () => {
  const mockTracker = jest.fn((req, res, next) => {
    req.user = { uid: 'authenticated-user' };
    next();
  });
  return mockTracker;
});

const mockAuthMiddlewareTracker = require('../middleware/authMiddleware.js');

jest.mock('../services/mailer.js', () => ({
  sendZyncEmail: jest.fn(() => Promise.resolve()),
}));

jest.mock('../utils/regexUtils.js', () => ({
  escapeRegExp: jest.fn((str) => str),
}));

const createObjectId = () => new mongoose.Types.ObjectId().toHexString();

const projectRoutes = require('../routes/projectRoutes');

describe('Project Routes Security', () => {
  let app;
  let mongoServer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();

    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }

    await mongoose.connect(uri);

    app = express();
    app.use(express.json());

    app.get = (key) => {
      if (key === 'io') return { emit: jest.fn() };
      return undefined;
    };
    app.use('/projects', projectRoutes);
  });

  beforeEach(() => {

    mockAuthMiddlewareTracker.mockClear();
  });

  afterEach(async () => {
    const collections = mongoose.connection.collections;
    for (const key of Object.keys(collections)) {
      await collections[key].deleteMany({});
    }
    jest.clearAllMocks();
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.connection.close();
    await mongoose.disconnect();
    await mongoServer?.stop();
  });

  it('POST /projects (Create Project) should require auth', async () => {
    await request(app)
      .post('/projects')
      .send({ name: 'Test', description: 'Desc' });

    expect(mockAuthMiddlewareTracker).toHaveBeenCalled();
  });

  it('GET /projects should require auth', async () => {
    await request(app).get('/projects');
    expect(mockAuthMiddlewareTracker).toHaveBeenCalled();
  });

  it('DELETE /projects/:id/team/:uid should require auth', async () => {
    const projectId = createObjectId();
    await request(app)
      .delete(`/projects/${projectId}/team/user2`);
    expect(mockAuthMiddlewareTracker).toHaveBeenCalled();
  });

  it('GET /projects/:id should require auth', async () => {
    const projectId = createObjectId();
    await request(app).get(`/projects/${projectId}`);
    expect(mockAuthMiddlewareTracker).toHaveBeenCalled();
  });

  it('DELETE /projects/:id should require auth', async () => {
    const projectId = createObjectId();
    await request(app).delete(`/projects/${projectId}`);
    expect(mockAuthMiddlewareTracker).toHaveBeenCalled();
  });

  it('PATCH /projects/:id should require auth', async () => {
    const projectId = createObjectId();
    await request(app)
      .patch(`/projects/${projectId}`)
      .send({ name: 'New Name' });
    expect(mockAuthMiddlewareTracker).toHaveBeenCalled();
  });

  it('POST /projects/:projectId/steps/:stepId/tasks should require auth', async () => {
    const projectId = createObjectId();
    const stepId = createObjectId();
    await request(app)
      .post(`/projects/${projectId}/steps/${stepId}/tasks`)
      .send({ title: 'Task' });
    expect(mockAuthMiddlewareTracker).toHaveBeenCalled();
  });

  it('PUT /projects/:projectId/steps/:stepId/tasks/:taskId should require auth', async () => {
    const projectId = createObjectId();
    const stepId = createObjectId();
    const taskId = createObjectId();
    await request(app)
      .put(`/projects/${projectId}/steps/${stepId}/tasks/${taskId}`)
      .send({ status: 'Done' });
    expect(mockAuthMiddlewareTracker).toHaveBeenCalled();
  });

  it('POST /projects/:projectId/quick-task should require auth', async () => {
    const projectId = createObjectId();
    await request(app)
      .post(`/projects/${projectId}/quick-task`)
      .send({ title: 'Quick Task' });
    expect(mockAuthMiddlewareTracker).toHaveBeenCalled();
  });

  it('POST /projects/:id/analyze-architecture should require auth', async () => {
    const projectId = createObjectId();
    await request(app)
      .post(`/projects/${projectId}/analyze-architecture`)
      .send({});
    expect(mockAuthMiddlewareTracker).toHaveBeenCalled();
  });
});
