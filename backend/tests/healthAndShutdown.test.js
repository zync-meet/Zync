const http = require('http');
const express = require('express');
const request = require('supertest');
const { Server } = require('socket.io');
const { io: connect } = require('socket.io-client');

jest.mock('../utils/database', () => ({ waitForDb: jest.fn(), dbStatus: () => ({ connected: false, attempts: 3 }) }));
const { waitForDb } = require('../utils/database');
const { drain } = require('../utils/shutdown');

describe('health', () => {
  const app = express().use(require('../routes/healthRoutes'));

  it('says that Zync is unavailable without its database, but still alive', async () => {
    waitForDb.mockResolvedValue(false);
    const health = await request(app).get('/health').expect(503);
    expect(health.body).toMatchObject({ status: 'unavailable', database: { connected: false } });
    await request(app).get('/livez').expect(200);
    // Uptime monitors often ask without a body.
    await request(app).head('/health').expect(503);
  });

  it('is healthy with it', async () => {
    // The memory of a test run says nothing about the server's.
    jest.spyOn(process, 'memoryUsage').mockReturnValue({ heapUsed: 1e8, heapTotal: 1e8, rss: 1e8 });
    waitForDb.mockResolvedValue(true);
    expect((await request(app).get('/health').expect(200)).body.status).toBe('healthy');
  });
});

describe('shutdown', () => {
  it('saves although somebody is connected and a request hangs, and lets the app reconnect', async () => {
    const server = http.createServer((req) => req.resume());
    const io = new Server(server);
    await new Promise((resolve) => server.listen(0, resolve));
    const url = `http://127.0.0.1:${server.address().port}`;
    const client = connect(url, { transports: ['websocket'] });
    await new Promise((resolve) => client.on('connect', resolve));
    const reason = new Promise((resolve) => client.on('disconnect', resolve));
    const hanging = http.get(`${url}/slow`).on('error', () => {});
    await new Promise((resolve) => setTimeout(resolve, 50));

    const save = jest.fn(async () => {});
    await drain({ io, server, save, requestTimeoutMs: 100 });
    expect(save).toHaveBeenCalledTimes(1);
    // After 'io server disconnect' an app would stay away for good.
    expect(await reason).not.toBe('io server disconnect');
    expect(client.active).toBe(true);
    client.close();
    hanging.destroy();
    server.closeAllConnections();
  });
});
