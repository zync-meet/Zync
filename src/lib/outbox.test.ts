import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { auth, apiRequest } = vi.hoisted(() => ({ auth: { currentUser: { uid: 'me' } as { uid: string } | null }, apiRequest: vi.fn() }));
vi.mock('./firebase', () => ({ auth }));
vi.mock('./upload', () => ({ uploadChatFile: vi.fn(async () => ({ fileUrl: '/file/1' })) }));
vi.mock('./api-request', async () => {
  class ApiError extends Error {
    constructor(message: string, public status: number) {
      super(message);
    }
  }
  class OfflineError extends Error {}
  return { ApiError, OfflineError, apiRequest };
});

import { ApiError, OfflineError } from './api-request';
import { cachedRequest } from './cached-request';
import { db } from './db';
import { flushOutbox, forgetPerson, onRefused, onSent, prepareSignOut, QUEUED, sendLater, waitingItems } from './outbox';

const refuse = (status: number) => new (ApiError as any)('No', status);
const item = (label: string, more = {}) => ({ kind: 'task' as const, scope: 'p', method: 'PUT' as const, path: `/${label}`, body: { label }, label, ...more });
const sentPaths = () => apiRequest.mock.calls.map(([path]) => path);

beforeEach(async () => {
  auth.currentUser = { uid: 'me' };
  apiRequest.mockReset();
  await Promise.all([db.outbox.clear(), db.cache.clear()]);
});

describe('outbox', () => {
  it('gives the answer of the server when there is a connection', async () => {
    apiRequest.mockResolvedValue({ ok: 1 });
    expect(await sendLater(item('a'))).toEqual({ ok: 1 });
    expect(await waitingItems()).toEqual([]);
  });

  it('keeps changes without a connection and sends them later in the same order', async () => {
    apiRequest.mockRejectedValue(new (OfflineError as any)('offline'));
    expect(await sendLater(item('a'))).toBe(QUEUED);
    expect(await sendLater(item('b'))).toBe(QUEUED);
    expect((await waitingItems()).map((entry) => entry.label)).toEqual(['a', 'b']);

    apiRequest.mockReset().mockResolvedValue({});
    const sent = vi.fn();
    const stop = onSent((entry, _result, awaited) => sent(entry.label, awaited));
    await flushOutbox();
    stop();
    expect(sentPaths()).toEqual(['/a', '/b']);
    expect(sent.mock.calls).toEqual([['a', false], ['b', false]]);
    expect(await waitingItems()).toEqual([]);
  });

  it('reports a refused change once and goes on with the next', async () => {
    apiRequest.mockImplementation(async (path) => {
      if (path === '/bad') {throw refuse(403);}
      return {};
    });
    const refused = vi.fn();
    const stop = onRefused((entry, _error, awaited) => refused(entry.label, awaited));
    await expect(sendLater(item('bad'))).rejects.toThrow('No');
    stop();
    expect(refused.mock.calls).toEqual([['bad', true]]);
    expect(await sendLater(item('good'))).toEqual({});
    expect(await waitingItems()).toEqual([]);
  });

  it('keeps a refused message, so its text is not lost', async () => {
    apiRequest.mockRejectedValue(refuse(403));
    await expect(sendLater(item('hello', { kind: 'message' }))).rejects.toThrow();
    expect((await waitingItems())[0]).toMatchObject({ label: 'hello', error: 'No' });
  });

  it('gives up on a change that breaks the server, but never because the server is away', async () => {
    apiRequest.mockRejectedValue(refuse(503));
    expect(await sendLater(item('a'))).toBe(QUEUED);
    for (let i = 0; i < 10; i += 1) {await flushOutbox();}
    expect(await waitingItems()).toHaveLength(1);

    apiRequest.mockRejectedValue(refuse(500));
    for (let i = 0; i < 5; i += 1) {await flushOutbox();}
    expect(await waitingItems()).toEqual([]);
  });

  it('does not mind deleting something that is already gone', async () => {
    apiRequest.mockRejectedValue(refuse(404));
    expect(await sendLater(item('gone', { method: 'DELETE' }))).toBeNull();
  });

  it('sends only the newest of several changes with the same key', async () => {
    apiRequest.mockRejectedValue(new (OfflineError as any)('offline'));
    await sendLater(item('old', { key: 'title' }));
    await sendLater(item('new', { key: 'title' }));
    expect((await waitingItems()).map((entry) => entry.label)).toEqual(['new']);
  });

  it('keeps unsent changes when somebody signs out, for them alone', async () => {
    apiRequest.mockRejectedValue(new (OfflineError as any)('offline'));
    await sendLater(item('mine'));
    await prepareSignOut('me');
    auth.currentUser = { uid: 'other' };
    apiRequest.mockReset().mockResolvedValue({});
    await flushOutbox();
    expect(apiRequest).not.toHaveBeenCalled();
    expect(await waitingItems('me')).toHaveLength(1);
    await forgetPerson('me');
    expect(await waitingItems('me')).toEqual([]);
  });
});

describe('cachedRequest', () => {
  it('uses the kept copy only when the server cannot be reached', async () => {
    apiRequest.mockResolvedValueOnce([1]);
    expect(await cachedRequest('list', '/list')).toEqual([1]);
    await vi.waitFor(async () => expect(await db.cache.count()).toBe(1));
    apiRequest.mockRejectedValueOnce(new (OfflineError as any)('offline'));
    expect(await cachedRequest('list', '/list')).toEqual([1]);
    apiRequest.mockRejectedValueOnce(refuse(403));
    await expect(cachedRequest('list', '/list')).rejects.toThrow('No');
    auth.currentUser = { uid: 'other' };
    apiRequest.mockRejectedValueOnce(new (OfflineError as any)('offline'));
    await expect(cachedRequest('list', '/list')).rejects.toThrow();
  });
});
