/** Signing in, against a real database: a fake one does not refuse conflicting updates. */
const express = require('express');
const request = require('supertest');

jest.mock('firebase-admin/auth', () => ({
  getAuth: () => ({ verifyIdToken: async (token) => ({ uid: token, email: `${token}@example.com` }) }),
}));
jest.mock('../services/mailer', () => ({ sendZyncEmail: jest.fn(async () => {}) }));
jest.mock('../services/geoService', () => ({ resolveIp: jest.fn(async () => null) }));
jest.mock('../services/sheetLogger', () => ({ appendRow: jest.fn(async () => {}) }));

const { useLiveDb } = require('./helpers/liveDb');
const User = require('../models/User');

const app = express().use(express.json()).use('/users', require('../routes/userRoutes'));
const sync = (body) => request(app).post('/users/sync').set('Authorization', 'Bearer ana').send(body);

describe('POST /users/sync', () => {
  useLiveDb({ indexes: [User] });

  it('makes the profile of a new person and updates it the next time', async () => {
    await sync({ displayName: 'Ana', timezone: 'Europe/Madrid' }).expect(200);
    const made = await User.findOne({ uid: 'ana' }).lean();
    expect(made).toMatchObject({
      email: 'ana@example.com', displayName: 'Ana', firstName: null, phoneNumber: null, status: 'online', welcomeNotificationSent: true,
    });
    expect(made.createdAt).toBeInstanceOf(Date);

    await sync({ firstName: 'Ana', phoneNumber: '123' }).expect(200);
    const updated = await User.findOne({ uid: 'ana' }).lean();
    expect(updated).toMatchObject({ firstName: 'Ana', phoneNumber: '123', timezone: 'Europe/Madrid' });
    expect(updated.createdAt).toEqual(made.createdAt);
    expect(await User.countDocuments()).toBe(1);
  });
});
