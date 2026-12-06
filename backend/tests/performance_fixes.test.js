/**
 * Regression tests for the latency / accuracy fixes:
 *  - cache.delByPattern works with redis v5 scanIterator (arrays of keys, empty pages)
 *  - webhook queue: failed deliveries can be retried; hung jobs time out
 *  - errorHandler maps CastError -> 400
 */
const express = require('express');
const request = require('supertest');

describe('cache.delByPattern (redis v5 scanIterator)', () => {
  test('handles empty SCAN pages and deletes every page of keys', async () => {
    const unlink = jest.fn().mockResolvedValue(1);
    const client = {
      unlink,
      scanIterator: async function* () {
        yield [];
        yield ['gh:repos:u1:1:30', 'gh:stats:u1'];
        yield [];
        yield ['gh:events:u1'];
      },
    };
    jest.resetModules();
    jest.doMock('../utils/redisClient', () => ({
      isAvailable: () => true,
      getRedisClient: () => client,
    }));
    const cache = require('../utils/cache');
    const deleted = await cache.delByPattern('gh:*:u1*');
    expect(deleted).toBe(3);
    expect(unlink).toHaveBeenCalledTimes(2);
    expect(unlink).toHaveBeenNthCalledWith(1, ['gh:repos:u1:1:30', 'gh:stats:u1']);
    jest.dontMock('../utils/redisClient');
  });
});

describe('webhook queue', () => {
  let queue;
  beforeEach(() => {
    jest.resetModules();
    jest.useRealTimers();
    queue = require('../services/webhookQueue');
    queue.__resetWebhookQueueForTests();
  });

  test('a failed delivery can be re-enqueued and processed on redelivery', async () => {
    let calls = 0;
    queue.registerWebhookProcessor(async () => {
      calls += 1;
      if (calls === 1) throw new Error('boom');
      return { ok: true };
    });

    const first = queue.enqueueWebhookJob({ deliveryId: 'd1', event: 'push', payload: {} });
    expect(first.duplicate).toBe(false);
    await queue.waitForWebhookQueueIdle(2000);
    expect(queue.getWebhookJobStatus('d1').status).toBe('failed');

    const redelivery = queue.enqueueWebhookJob({ deliveryId: 'd1', event: 'push', payload: {} });
    expect(redelivery.duplicate).toBe(false);
    await queue.waitForWebhookQueueIdle(2000);
    expect(queue.getWebhookJobStatus('d1').status).toBe('completed');
    expect(calls).toBe(2);
  });

  test('a completed delivery is still treated as a duplicate', async () => {
    queue.registerWebhookProcessor(async () => ({ ok: true }));
    queue.enqueueWebhookJob({ deliveryId: 'd2', event: 'push', payload: {} });
    await queue.waitForWebhookQueueIdle(2000);
    const again = queue.enqueueWebhookJob({ deliveryId: 'd2', event: 'push', payload: {} });
    expect(again.duplicate).toBe(true);
  });

  test('a hung job times out and does not block the next job', async () => {
    process.env.WEBHOOK_JOB_TIMEOUT_MS = '150';
    jest.resetModules();
    queue = require('../services/webhookQueue');
    queue.__resetWebhookQueueForTests();
    queue.registerWebhookProcessor(async (item) => {
      if (item.deliveryId === 'hung') return new Promise(() => {});
      return { ok: true };
    });
    queue.enqueueWebhookJob({ deliveryId: 'hung', event: 'push', payload: {} });
    queue.enqueueWebhookJob({ deliveryId: 'next', event: 'push', payload: {} });
    await queue.waitForWebhookQueueIdle(3000);
    expect(queue.getWebhookJobStatus('hung').status).toBe('failed');
    expect(queue.getWebhookJobStatus('hung').error).toMatch(/timed out/);
    expect(queue.getWebhookJobStatus('next').status).toBe('completed');
    delete process.env.WEBHOOK_JOB_TIMEOUT_MS;
  });
});

describe('errorHandler', () => {
  const errorHandler = require('../middleware/errorHandler');
  const mk = (err) => {
    const app = express();
    app.get('/x', (req, res, next) => next(err));
    app.use(errorHandler);
    return app;
  };

  test('CastError -> 400 Invalid id', async () => {
    const err = new Error('Cast to ObjectId failed');
    err.name = 'CastError';
    const res = await request(mk(err)).get('/x');
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Invalid id');
  });

  test('unknown errors still -> 500 without leaking details', async () => {
    const res = await request(mk(new Error('secret db detail'))).get('/x');
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toMatch(/secret db detail/);
  });
});
