/** Login with LinkedIn, with a stand-in for LinkedIn and Firebase. */
Object.assign(process.env, { LINKEDIN_CLIENT_ID: 'our-id', LINKEDIN_CLIENT_SECRET: 'our-secret', FRONTEND_URL: 'https://zync.test' });
const mockAuth = { getUserByEmail: jest.fn(), createUser: jest.fn(), createCustomToken: jest.fn(async (uid) => `token-of-${uid}`) };
jest.mock('firebase-admin/auth', () => ({ getAuth: () => mockAuth }));
jest.mock('firebase-admin/app', () => ({ getApps: () => [{}], initializeApp: jest.fn() }));
jest.mock('axios');

const axios = require('axios');
const express = require('express');
const request = require('supertest');

const app = express().use('/api/linkedin', require('../routes/linkedinRoutes'));

const logIn = async (profile) => {
  axios.post.mockResolvedValue({ data: { access_token: 'linkedin-token' } });
  axios.get.mockResolvedValue({ data: profile });
  const agent = request.agent(app);
  const { state } = Object.fromEntries(new URL((await agent.get('/api/linkedin/auth')).headers.location).searchParams);
  return (await agent.get(`/api/linkedin/callback?code=the-code&state=${state}`)).headers.location;
};

test('a new person gets an account and is logged in', async () => {
  mockAuth.getUserByEmail.mockRejectedValue(Object.assign(new Error('none'), { code: 'auth/user-not-found' }));
  mockAuth.createUser.mockImplementation(async (user) => user);
  expect(await logIn({ sub: '7', name: 'Ana Lee', email: 'ana@x.com', email_verified: true }))
    .toBe('https://zync.test/login?customToken=token-of-linkedin:7');

  // LinkedIn answers only when our secret is in the request, and it is not in the address, which ends up in logs.
  const [address, sent] = axios.post.mock.calls[0];
  expect(address).not.toContain('our-secret');
  expect(Object.fromEntries(sent)).toMatchObject({ grant_type: 'authorization_code', code: 'the-code', client_id: 'our-id', client_secret: 'our-secret' });
});

test('an address that LinkedIn has not checked does not open an account', async () => {
  mockAuth.createCustomToken.mockClear();
  expect(await logIn({ sub: '8', name: 'Eve', email: 'ana@x.com', email_verified: false })).toContain('not%20verified');
  expect(mockAuth.createCustomToken).not.toHaveBeenCalled();
});
