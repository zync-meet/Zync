/** Phase 2: shared folders, meetings, notifications, calendar and Google sync. */
process.env.GOOGLE_CLIENT_ID = 'id';
process.env.GOOGLE_CLIENT_SECRET = 'secret';
process.env.FRONTEND_URL = 'https://app.test';
process.env.ENCRYPTION_KEY = 'mock-key';

const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

jest.setTimeout(30000);
jest.mock('../middleware/authMiddleware.js', () =>
  jest.fn((req, res, next) => {
    req.user = { uid: req.headers['x-test-uid'] };
    next();
  })
);
jest.mock('../services/mailer.js', () => ({ sendZyncEmail: jest.fn(() => Promise.resolve()) }));
jest.mock('../services/pushNotificationService.js', () => ({ sendPushNotification: jest.fn(() => Promise.resolve()) }));

/** A tiny Google: remembers events per refresh token. */
const mockGoogle = { calendars: {}, tokens: null, fail: null };
jest.mock('googleapis', () => {
  class OAuth2 {
    generateAuthUrl(options) { return `https://google.test/?${new URLSearchParams({ ...options, scope: options.scope.join(' ') })}`; }
    async getToken() { return { tokens: mockGoogle.tokens }; }
    setCredentials(credentials) { this.credentials = credentials; }
    async revokeToken() {}
  }
  const error = (status, data) => Object.assign(new Error(`google ${status}`), { response: { status, data } });
  return {
    google: {
      auth: { OAuth2 },
      calendar: ({ auth }) => {
        const store = (mockGoogle.calendars[auth.credentials.refresh_token] ||= new Map());
        const guard = () => { if (mockGoogle.fail) throw mockGoogle.fail; };
        return {
          events: {
            insert: async ({ requestBody }) => {
              guard();
              if (!/^[a-v0-9]{5,1024}$/.test(requestBody.id)) throw error(400);
              if (store.has(requestBody.id)) throw error(409);
              store.set(requestBody.id, requestBody);
            },
            update: async ({ eventId, requestBody }) => { guard(); store.set(eventId, requestBody); },
            delete: async ({ eventId }) => { guard(); if (!store.delete(eventId)) throw error(404); },
            list: async () => { guard(); return { data: { items: [...store.values()] } }; },
          },
        };
      },
    },
  };
});

const { sendZyncEmail } = require('../services/mailer.js');
const { sendPushNotification } = require('../services/pushNotificationService.js');
const googleCalendar = require('../services/googleCalendar');
const meetingService = require('../services/meetingService');
const { notify, markGroupRead } = require('../services/notificationService');
const Folder = require('../models/Folder');
const Meeting = require('../models/Meeting');
const Note = require('../models/Note');
const Notification = require('../models/Notification');
const Project = require('../models/Project');
const Step = require('../models/Step');
const Team = require('../models/Team');
const User = require('../models/User');

let app, mongo;
const as = (uid, method, path, body) => request(app)[method](path).set('x-test-uid', uid).send(body);
const settle = () => new Promise((resolve) => setTimeout(resolve, 150));
const inHours = (hours) => new Date(Date.now() + hours * 3600000);
const typesFor = async (uid) => (await Notification.find({ userId: uid }).sort({ createdAt: 1 }).lean()).map((n) => n.type);

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  app = express();
  app.use(express.json());
  app.use('/notes', require('../routes/noteRoutes'));
  app.use('/meet', require('../routes/meetRoutes'));
  app.use('/calendar', require('../routes/calendarRoutes'));
  app.use('/google', require('../routes/googleRoutes'));
  app.use('/notifications', require('../routes/notificationRoutes'));
  app.use('/projects', require('../routes/projectRoutes'));
});
afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});
beforeEach(async () => {
  await settle();
  jest.clearAllMocks();
  Object.assign(mockGoogle, { calendars: {}, tokens: null, fail: null });
  for (const collection of Object.values(mongoose.connection.collections)) await collection.deleteMany({});
  await User.create({ uid: 'ana', email: 'ana@t.com', displayName: 'Ana', timezone: 'Asia/Kolkata' });
  await User.create({ uid: 'ben', email: 'ben@t.com', displayName: 'Ben', timezone: 'America/New_York' });
  await User.create({ uid: 'cat', email: 'cat@t.com', displayName: 'Cat' });
  await User.create({ uid: 'stranger', email: 's@t.com', displayName: 'S' });
  await Team.create({ name: 'T', inviteCode: 'C', ownerId: 'ana', members: ['ana', 'ben', 'cat'] });
});

describe('shared folders', () => {
  let folder, note;
  beforeEach(async () => {
    folder = await Folder.create({ name: 'Docs', ownerId: 'ana' });
    note = await Note.create({ title: 'Plan', ownerId: 'ana', folderId: String(folder._id), content: {} });
  });
  const share = (role) => as('ana', 'post', `/notes/folders/${folder._id}/share`, { collaboratorIds: ['ben'], role });

  test('viewers can read but not change, editors can do both', async () => {
    await share('viewer');
    expect((await as('ben', 'get', `/notes/${note._id}`)).body.myAccess).toBe('viewer');
    expect((await as('ben', 'put', `/notes/${note._id}`, { title: 'X' })).body.title).toBe('Plan');
    expect((await as('ben', 'post', '/notes', { title: 'N', folderId: String(folder._id) })).status).toBe(403);

    await share('editor');
    expect((await as('ben', 'get', '/notes')).body[0].myAccess).toBe('editor');
    expect((await as('ben', 'put', `/notes/${note._id}`, { title: 'X' })).body.title).toBe('X');
    expect((await as('ben', 'post', '/notes', { title: 'N', folderId: String(folder._id) })).status).toBe(201);
    await settle();
    expect(await typesFor('ben')).toEqual(['note-shared']); // changing the role is not a new share
  });
  test('removing someone ends their access, and sharing again starts as viewer', async () => {
    await share('editor');
    await as('ana', 'post', `/notes/folders/${folder._id}/unshare`, { userId: 'ben' });
    expect((await as('ben', 'get', `/notes/${note._id}`)).status).toBe(403);
    await share();
    expect((await as('ben', 'get', `/notes/${note._id}`)).body.myAccess).toBe('viewer');
  });
  test('people are listed by name and role', async () => {
    await share('editor');
    expect((await as('ben', 'get', `/notes/folders/${folder._id}/people`)).body).toEqual([
      { uid: 'ana', name: 'Ana', photoURL: null, role: 'owner' },
      { uid: 'ben', name: 'Ben', photoURL: null, role: 'editor' },
    ]);
    expect((await as('stranger', 'get', `/notes/folders/${folder._id}/people`)).status).toBe(404);
  });
  test('deleting a folder keeps the notes other people wrote in it', async () => {
    await share('editor');
    const theirs = (await as('ben', 'post', '/notes', { title: 'Mine', folderId: String(folder._id) })).body;
    await as('ana', 'delete', `/notes/folders/${folder._id}`);
    expect(await Note.findById(note._id)).toBeNull();
    expect(await Note.findById(theirs.id).lean()).toMatchObject({ title: 'Mine', folderId: null });
  });
  test('nobody can put a note in, or read one through, a folder that is not theirs', async () => {
    const own = await Note.create({ title: 'S', ownerId: 'stranger', content: {} });
    expect((await as('stranger', 'put', `/notes/${own._id}`, { folderId: String(folder._id) })).status).toBe(403);
    await share('editor');
    expect((await as('ben', 'put', `/notes/${note._id}`, { folderId: null })).status).toBe(403);
  });
  test('pinning is personal, and viewers can pin too', async () => {
    await share('viewer');
    expect((await as('ben', 'put', `/notes/${note._id}`, { isPinned: true })).body.isPinned).toBe(true);
    expect((await as('ben', 'get', '/notes')).body[0].isPinned).toBe(true);
    const mine = (await as('ana', 'get', '/notes')).body[0];
    expect([mine.isPinned, mine.pinnedBy]).toEqual([false, undefined]);
    await as('ben', 'put', `/notes/${note._id}`, { isPinned: false });
    expect((await as('ben', 'get', '/notes')).body[0].isPinned).toBe(false);
  });
  test('a team mate can be picked instead of typing an email', async () => {
    const single = await Note.create({ title: 'One', ownerId: 'ana', content: {} });
    expect((await as('ana', 'post', `/notes/${single._id}/share`, { userId: 'ben', role: 'viewer' })).status).toBe(200);
    expect((await as('ben', 'get', `/notes/${single._id}`)).body.myAccess).toBe('viewer');
    expect((await as('ana', 'post', `/notes/${single._id}/share`, { userId: { $ne: null } })).status).toBe(400);
  });
  test('a note can be shared for reading only, and the role changed later', async () => {
    const single = await Note.create({ title: 'One', ownerId: 'ana', content: {} });
    await as('ana', 'post', `/notes/${single._id}/share`, { email: 'BEN@t.com', role: 'viewer' });
    expect((await as('ben', 'get', `/notes/${single._id}`)).body.myAccess).toBe('viewer');
    await as('ana', 'post', `/notes/${single._id}/share`, { email: 'ben@t.com', role: 'editor' });
    expect((await as('ben', 'get', `/notes/${single._id}`)).body.myAccess).toBe('editor');
    expect((await as('ana', 'post', `/notes/${single._id}/share`, { email: 'ben@t.com', role: 'owner' })).status).toBe(400);
  });
});

describe('meetings', () => {
  const schedule = async (body = {}) => {
    const res = await as('ana', 'post', '/meet/schedule', { title: 'Standup', startTime: '2099-03-02T14:00:00Z', participantIds: ['ben'], ...body });
    expect(res.status).toBe(201);
    await settle();
    return res.body;
  };

  test('invited people see the meeting, others do not', async () => {
    const meeting = await schedule();
    expect((await as('ben', 'get', '/meet/user/ben')).body.map((m) => m.id)).toEqual([meeting.id]);
    expect((await as('cat', 'get', '/meet/user/cat')).body).toEqual([]);
    expect(await typesFor('ben')).toEqual(['meeting-invite']);
  });
  test('the invitation shows the time on the reader’s own clock', async () => {
    await schedule({ participantIds: ['ben', 'cat'] });
    const mailTo = (email) => sendZyncEmail.mock.calls.find(([to]) => to === email);
    expect(mailTo('ben@t.com')[3]).toMatch(/9:00\sAM EST/);
    expect(mailTo('cat@t.com')[3]).toMatch(/7:30\sPM GMT\+5:30/); // no zone known: the organizer's
  });
  test.each([
    [{ startTime: 'soon' }],
    [{ startTime: '2099-01-01T10:00:00Z', endTime: '2099-01-01T09:00:00Z' }],
    [{ participantIds: ['stranger'] }],
    [{ participantIds: 'ben' }],
  ])('rejects %j', async (body) => {
    const res = await as('ana', 'post', '/meet/schedule', { title: 'A', startTime: '2099-03-02T14:00:00Z', ...body });
    expect(res.status).toBe(400);
    expect(await Meeting.countDocuments()).toBe(0);
  });
  test('moving it keeps the length, resets the reminder and tells the right people', async () => {
    const meeting = await schedule({ endTime: '2099-03-02T14:30:00Z' });
    await Meeting.updateOne({ _id: meeting.id }, { reminderSentAt: new Date() });
    await Notification.deleteMany({});
    const res = await as('ana', 'patch', `/meet/${meeting.id}`, { startTime: '2099-03-03T10:00:00Z', participantIds: ['ben', 'cat'] });
    expect(res.body.endTime).toBe('2099-03-03T10:30:00.000Z');
    expect((await Meeting.findById(meeting.id)).reminderSentAt).toBeNull();
    await settle();
    expect(await typesFor('ben')).toEqual(['meeting-updated']);
    expect(await typesFor('cat')).toEqual(['meeting-invite']);
  });
  test('only the organizer can change or cancel; cancelling tells everyone', async () => {
    const meeting = await schedule();
    expect((await as('ben', 'patch', `/meet/${meeting.id}`, { title: 'X' })).status).toBe(403);
    expect((await as('ben', 'delete', `/meet/${meeting.id}`)).status).toBe(403);
    expect((await as('ana', 'delete', `/meet/${meeting.id}`)).status).toBe(200);
    await settle();
    expect(await typesFor('ben')).toEqual(['meeting-invite', 'meeting-cancelled']);
  });
  test('each person gets one reminder, even with two servers running', async () => {
    await schedule({ startTime: inHours(0.1), participantIds: ['ben'] });
    await schedule({ startTime: inHours(1), participantIds: ['cat'] });
    await Notification.deleteMany({});
    await Promise.all([meetingService.sendDueReminders(), meetingService.sendDueReminders()]);
    await meetingService.sendDueReminders();
    expect(await typesFor('ana')).toEqual(['meeting-reminder']);
    expect(await typesFor('ben')).toEqual(['meeting-reminder']);
    expect(await typesFor('cat')).toEqual([]);
  });
});

describe('notifications', () => {
  test('messages from one person are merged until read', async () => {
    const chat = (body) => notify({ userIds: ['ana'], type: 'chat', title: 'Ben', body, groupKey: 'chat:ben', push: false });
    await chat('one');
    await chat('two');
    let list = (await as('ana', 'get', '/notifications')).body;
    expect(list).toMatchObject({ unread: 1, items: [{ body: 'two', count: 2 }] });
    await markGroupRead('ana', 'chat:ben');
    await chat('three');
    list = (await as('ana', 'get', '/notifications')).body;
    expect(list.unread).toBe(1);
    expect(list.items.map((n) => n.count)).toEqual([1, 2]);
    expect(sendPushNotification).not.toHaveBeenCalled();
  });
  test('people only read and clear their own', async () => {
    await notify({ userIds: ['ana', 'ben'], type: 'x', title: 'Hi' });
    const [mine] = (await as('ana', 'get', '/notifications')).body.items;
    await as('ben', 'post', '/notifications/read', { ids: [mine.id] });
    expect((await as('ana', 'get', '/notifications')).body.unread).toBe(1);
    expect((await as('ana', 'post', '/notifications/read', { ids: [{ $ne: null }] })).status).toBe(400);
    expect((await as('ana', 'post', '/notifications/read', { all: true })).body.unread).toBe(0);
    expect((await as('ben', 'get', '/notifications')).body.unread).toBe(1);
  });
});

describe('calendar', () => {
  let project;
  const createTask = async (body) => (await as('ana', 'post', `/projects/${project._id}/quick-task`, body)).body.task;
  beforeEach(async () => {
    const ana = await User.findOne({ uid: 'ana' });
    project = await Project.create({ name: 'P', description: 'd', ownerId: ana._id, ownerUid: 'ana', team: ['ben'] });
    await Step.create({ title: 'Backlog', order: 0, projectId: project._id });
  });
  const connectGoogle = async (uid) => {
    mockGoogle.tokens = {
      refresh_token: `refresh-${uid}`,
      scope: 'openid https://www.googleapis.com/auth/calendar.events',
      id_token: `h.${Buffer.from(JSON.stringify({ email: `${uid}@gmail.com` })).toString('base64url')}.s`,
    };
    const res = await as(uid, 'post', '/google/calendar/connect', { code: 'c', state: googleCalendar.createState(uid) });
    expect(res.body).toMatchObject({ connected: true, email: `${uid}@gmail.com` });
    await settle();
  };
  const googleTitles = (uid) => [...(mockGoogle.calendars[`refresh-${uid}`]?.values() || [])].map((event) => event.summary);

  test('shows due tasks and meetings of the asked days only', async () => {
    await createTask({ title: 'In', dueDate: '2099-03-10', assignedTo: 'ben' });
    await createTask({ title: 'Out', dueDate: '2099-04-10' });
    await as('ana', 'post', '/meet/schedule', { title: 'M', startTime: '2099-03-05T10:00:00Z', participantIds: ['ben'] });
    const { body } = await as('ben', 'get', '/calendar/events?from=2099-03-01&to=2099-03-31');
    expect(body.tasks.map((task) => [task.title, task.projectName])).toEqual([['In', 'P']]);
    expect(body.meetings.map((meeting) => meeting.title)).toEqual(['M']);
    expect((await as('stranger', 'get', '/calendar/events?from=2099-03-01&to=2099-03-31')).body).toMatchObject({ tasks: [], meetings: [] });
    expect((await as('ben', 'get', '/calendar/events?from=2099-01-01&to=2099-12-31')).status).toBe(400);
  });

  test('a Google link only works for the person who started it', async () => {
    mockGoogle.tokens = { refresh_token: 'r', scope: 'https://www.googleapis.com/auth/calendar.events' };
    const state = googleCalendar.createState('stranger');
    expect((await as('ana', 'post', '/google/calendar/connect', { code: 'c', state })).status).toBe(400);
    expect((await as('stranger', 'post', '/google/calendar/connect', { code: 'c', state: `${state}x` })).status).toBe(400);
    expect((await as('ana', 'get', '/google/calendar/status')).body.connected).toBe(false);
  });
  test('refuses when the calendar permission was not ticked', async () => {
    mockGoogle.tokens = { refresh_token: 'r', scope: 'openid email' };
    const res = await as('ana', 'post', '/google/calendar/connect', { code: 'c', state: googleCalendar.createState('ana') });
    expect(res.status).toBe(400);
  });
  test('the Google token is stored encrypted and never sent out', async () => {
    await connectGoogle('ana');
    const stored = (await User.findOne({ uid: 'ana' }).lean()).googleIntegration.refreshToken;
    expect(stored).not.toContain('refresh-ana');
  });

  test('connecting brings over what is already planned', async () => {
    await createTask({ title: 'Old', dueDate: '2099-03-10', assignedTo: 'ben' });
    await as('ana', 'post', '/meet/schedule', { title: 'M', startTime: '2099-03-05T10:00:00Z', participantIds: ['ben'] });
    await connectGoogle('ben');
    expect(googleTitles('ben').sort()).toEqual(['M', 'TASK-1 Old']);
  });
  test('Google follows a task as it changes', async () => {
    await connectGoogle('ana');
    await connectGoogle('ben');
    const task = await createTask({ title: 'Ship', dueDate: '2099-03-31', assignedTo: 'ben' });
    await settle();
    expect(googleTitles('ben')).toEqual(['TASK-1 Ship']);
    expect([...mockGoogle.calendars['refresh-ben'].values()][0]).toMatchObject({ start: { date: '2099-03-31' }, end: { date: '2099-04-01' } });

    const put = async (body) => { await as('ana', 'put', `/projects/${project._id}/steps/${task.stepId}/tasks/${task.id}`, body); await settle(); };
    await put({ title: 'Ship it' });
    expect(googleTitles('ben')).toEqual(['TASK-1 Ship it']);
    await put({ assignedTo: 'ana' });
    expect([googleTitles('ben'), googleTitles('ana')]).toEqual([[], ['TASK-1 Ship it']]);
    await put({ status: 'Done' });
    expect(googleTitles('ana')).toEqual([]);
    await put({ status: 'Active' });
    await as('ana', 'delete', `/projects/${project._id}/steps/${task.stepId}/tasks/${task.id}`);
    await settle();
    expect(googleTitles('ana')).toEqual([]);
  });
  test('own Google events are shown once, without those Zync wrote', async () => {
    await connectGoogle('ben');
    await createTask({ title: 'Ship', dueDate: '2099-03-10', assignedTo: 'ben' });
    await settle();
    mockGoogle.calendars['refresh-ben'].set('own', { id: 'own', summary: 'Dentist', start: { date: '2099-03-11' }, end: { date: '2099-03-12' } });
    const { body } = await as('ben', 'get', '/calendar/events?from=2099-03-01&to=2099-03-31');
    expect(body.google.map((event) => event.title)).toEqual(['Dentist']);
  });
  test('when access was removed at Google, Zync keeps working and asks to reconnect', async () => {
    await connectGoogle('ben');
    mockGoogle.fail = Object.assign(new Error('x'), { response: { status: 400, data: { error: 'invalid_grant' } } });
    const { status, body } = await as('ben', 'get', '/calendar/events?from=2099-03-01&to=2099-03-31');
    expect(status).toBe(200);
    expect(body.googleFailed).toBe(true);
    expect((await as('ben', 'get', '/google/calendar/status')).body).toMatchObject({ connected: false, needsReconnect: true });
  });
});
