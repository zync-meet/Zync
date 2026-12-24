/**
 * database.test.js
 *
 * The Kilo gateway used to call process.exit(1) when MongoDB refused its
 * connection, so Render restarted it in a loop and the AI proxy was down
 * with it. A Mongo outage must now leave the process running, retry in the
 * background, and answer 503 only on the routes that need the database.
 */
jest.mock('mongoose', () => {
  const { EventEmitter } = require('events');
  const connection = new EventEmitter();
  connection.readyState = 0;
  return { connection, connect: jest.fn(), set: jest.fn() };
});

const mongoose = require('mongoose');

function loadDatabase() {
  let mod;
  jest.isolateModules(() => {
    mod = require('../utils/database');
  });
  return mod;
}

const silentLog = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };

function mockRes() {
  const res = {};
  res.set = jest.fn(() => res);
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
}

describe('database connection', () => {
  let exitSpy;

  beforeEach(() => {
    jest.useFakeTimers();
    mongoose.connection.readyState = 0;
    mongoose.connection.removeAllListeners();
    mongoose.connect.mockReset();
    exitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit must not be called');
    });
  });

  afterEach(() => {
    jest.useRealTimers();
    exitSpy.mockRestore();
  });

  test('requireDb answers 503 while MongoDB is down', async () => {
    const { connectWithRetry, requireDb } = loadDatabase();
    connectWithRetry(undefined, { log: silentLog });
    const res = mockRes();
    const next = jest.fn();

    await requireDb({}, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.set).toHaveBeenCalledWith('Retry-After', '30');
  });

  test('requireDb passes through once MongoDB is connected', async () => {
    const { requireDb } = loadDatabase();
    mongoose.connection.readyState = 1;
    const next = jest.fn();

    await requireDb({}, mockRes(), next);

    expect(next).toHaveBeenCalled();
  });

  test('a request waits a moment for a server that is just starting', async () => {
    const db = loadDatabase();
    mongoose.connect.mockReturnValue(new Promise(() => {}));
    db.connectWithRetry('mongodb://example.invalid/zync', { log: silentLog });

    const early = db.waitForDb();
    mongoose.connection.readyState = 1;
    mongoose.connection.emit('connected');
    expect(await early).toBe(true);

    // It is lost and stays away: only the first ones wait for it.
    mongoose.connection.readyState = 0;
    const lost = db.waitForDb();
    jest.advanceTimersByTime(5000);
    expect(await lost).toBe(false);
    expect(await db.waitForDb()).toBe(false);
    db.stopRetrying();
  });

  test('a failed connection retries with backoff instead of exiting', async () => {
    const db = loadDatabase();
    mongoose.connect
      .mockRejectedValueOnce(new Error('connection closed'))
      .mockRejectedValueOnce(new Error('connection closed'))
      .mockResolvedValueOnce(mongoose);

    db.connectWithRetry('mongodb://example.invalid/zync', { log: silentLog });
    expect(mongoose.connect).toHaveBeenCalledTimes(1);

    await Promise.resolve();
    await Promise.resolve();
    jest.advanceTimersByTime(60000);
    expect(mongoose.connect).toHaveBeenCalledTimes(2);

    await Promise.resolve();
    await Promise.resolve();
    jest.advanceTimersByTime(60000);
    expect(mongoose.connect).toHaveBeenCalledTimes(3);

    await Promise.resolve();
    await Promise.resolve();
    expect(exitSpy).not.toHaveBeenCalled();
    expect(db.dbStatus().attempts).toBe(3);
    db.stopRetrying();
  });

  test('a connection error event does not crash the process', () => {
    const db = loadDatabase();
    mongoose.connect.mockReturnValue(new Promise(() => {}));
    db.connectWithRetry('mongodb://example.invalid/zync', { log: silentLog });

    expect(() => mongoose.connection.emit('error', new Error('boom'))).not.toThrow();
    db.stopRetrying();
  });

  test('a missing MONGO_URI warns and keeps running', () => {
    const db = loadDatabase();

    db.connectWithRetry(undefined, { log: silentLog });

    expect(silentLog.warn).toHaveBeenCalled();
    expect(mongoose.connect).not.toHaveBeenCalled();
    expect(exitSpy).not.toHaveBeenCalled();
  });

  test('backoff grows and is capped at 60s', () => {
    const { backoffDelay } = loadDatabase();
    for (let i = 0; i < 50; i += 1) {
      expect(backoffDelay(1)).toBeLessThanOrEqual(2000);
      expect(backoffDelay(10)).toBeLessThanOrEqual(60000);
      expect(backoffDelay(10)).toBeGreaterThanOrEqual(30000);
    }
  });
});

it('connects with TLS and the right settings for each kind of database', () => {
  const { connectOptions } = require('../config/mongo');
  expect(connectOptions('mongodb://127.0.0.1:27017/zync')).not.toHaveProperty('tls');
  const atlas = connectOptions('mongodb+srv://a:b@cluster0.abc.mongodb.net');
  expect(atlas).toMatchObject({ tls: true, dbName: 'ZYNC_USER' });
  expect(atlas).not.toHaveProperty('retryWrites');
  expect(connectOptions('mongodb://a:b@x.adb.eu-1.oraclecloudapps.com:27017').retryWrites).toBe(false);
});
