import { onAuthStateChanged } from 'firebase/auth';
import { ApiError, OfflineError, apiRequest } from './api-request';
import { db, type OutboxItem } from './db';
import { auth } from './firebase';
import { uploadChatFile } from './upload';

/*
 * Things the person does are written down here first and then sent, oldest
 * first. Without a connection they wait, also when the app is closed meanwhile.
 */

type NewItem = Pick<OutboxItem, 'kind' | 'scope' | 'method' | 'path' | 'body' | 'label' | 'file' | 'task' | 'key'>;
/** `awaited`: whoever started it is still waiting for the answer and tells the person. */
type Listener = (item: OutboxItem, result: any, awaited: boolean) => void;

const RETRY_MS = [3000, 10000, 30000, 60000];
/** After this many "server error" answers the item itself is probably the problem. */
const MAX_SERVER_ERRORS = 5;
/** The server or its database is away. That can take hours, so changes wait for as long as it takes. */
const UNREACHABLE = [502, 503, 504];

const sentListeners = new Set<Listener>();
const refusedListeners = new Set<Listener>();
const waiting = new Map<number, { resolve: (result: any) => void; reject: (error: Error) => void }>();
let running: Promise<void> | null = null;
let again = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let failures = 0;

const listenTo = (listeners: Set<Listener>) => (listener: Listener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export const onSent = listenTo(sentListeners);
export const onRefused = listenTo(refusedListeners);

const settle = (item: OutboxItem, how: 'resolve' | 'reject', value: any) => {
  waiting.get(item.id!)?.[how](value);
  waiting.delete(item.id!);
};

/** Whether this answer means "not now" and not "never". */
export const isTemporary = (error: unknown) =>
  !(error instanceof ApiError) || error.status === 401 || error.status === 408 || error.status === 429 || error.status >= 500;

const deliver = async (item: OutboxItem) => {
  let { body } = item;
  if (item.file) {
    const { fileUrl } = await uploadChatFile(item.file);
    body = { ...body, fileUrl };
    await db.outbox.update(item.id!, { body, file: undefined });
  }
  try {
    return await apiRequest(item.path, { method: item.method, body });
  } catch (error) {
    // Deleting something that is already gone is fine.
    if (item.method === 'DELETE' && error instanceof ApiError && error.status === 404) {return null;}
    throw error;
  }
};

const next = async (uid: string) => (await db.outbox.where({ uid }).sortBy('id')).find((item) => !item.error);

const sendAll = async (uid: string) => {
  for (let item = await next(uid); item && auth.currentUser?.uid === uid; item = await next(uid)) {
    try {
      const result = await deliver(item);
      await db.outbox.delete(item.id!);
      failures = 0;
      const awaited = waiting.has(item.id!);
      sentListeners.forEach((listener) => listener(item!, result, awaited));
      settle(item, 'resolve', result);
    } catch (error) {
      const attempts = item.attempts + (error instanceof ApiError && error.status >= 500 && !UNREACHABLE.includes(error.status) ? 1 : 0);
      if (isTemporary(error) && attempts < MAX_SERVER_ERRORS) {
        await db.outbox.update(item.id!, { attempts });
        throw error;
      }
      const message = (error as Error).message;
      const awaited = waiting.has(item.id!);
      // A refused message stays in its chat; a refused change is only reported.
      if (item.kind === 'message') {
        await db.outbox.update(item.id!, { error: message });
      } else {
        await db.outbox.delete(item.id!);
      }
      refusedListeners.forEach((listener) => listener({ ...item!, error: message }, error, awaited));
      settle(item, 'reject', error as Error);
    }
  }
};

/** Only one tab sends at a time, or things could arrive twice. */
const alone = (action: () => Promise<void>): Promise<void> =>
  navigator.locks ? navigator.locks.request('zync-outbox', action) : action();

/** Sends what is waiting. Safe to call at any time. */
export const flushOutbox = (): Promise<void> => {
  if (running) {
    again = true;
    return running;
  }
  const uid = auth.currentUser?.uid;
  if (!uid) {return Promise.resolve();}
  clearTimeout(timer);
  running = alone(() => sendAll(uid))
    .catch((error) => {
      // Whoever is waiting for an answer now hears that it is saved for later.
      waiting.forEach(({ resolve }) => resolve(QUEUED));
      waiting.clear();
      if (!(error instanceof OfflineError)) {console.warn('[Outbox] Trying again later:', error);}
      timer = setTimeout(flushOutbox, RETRY_MS[Math.min(failures, RETRY_MS.length - 1)]);
      failures += 1;
      again = false;
    })
    .finally(() => {
      running = null;
      if (again) {
        again = false;
        flushOutbox();
      }
    });
  return running;
};

/** What `sendLater` answers when there is no connection. */
export const QUEUED = Symbol('queued');

/**
 * Keeps something and sends it as soon as possible.
 * @returns the answer of the server, or QUEUED when it has to wait; rejects when the server refuses it
 */
export const sendLater = async (item: NewItem): Promise<any> => {
  const uid = auth.currentUser?.uid;
  if (!uid) {throw new Error('Sign in first');}
  if (item.key) {
    const older = (await db.outbox.where({ uid, key: item.key }).primaryKeys()) as number[];
    older.forEach((id) => settle({ id } as OutboxItem, 'resolve', QUEUED));
    await db.outbox.bulkDelete(older);
  }
  const id = await db.outbox.add({ ...item, uid, createdAt: new Date().toISOString(), attempts: 0 });
  const answer = new Promise((resolve, reject) => waiting.set(id, { resolve, reject }));
  answer.catch(() => {}); // not everybody waits for it
  flushOutbox();
  return answer;
};

export const retry = async (id: number) => {
  await db.outbox.update(id, { error: undefined, attempts: 0 });
  await flushOutbox();
};
export const discard = (id: number) => db.outbox.delete(id);

/** Called once by the app. */
export const startOutbox = () => {
  const wake = () => {
    failures = 0;
    flushOutbox();
  };
  const onVisible = () => document.visibilityState === 'visible' && wake();
  window.addEventListener('online', wake);
  document.addEventListener('visibilitychange', onVisible);
  const stopAuth = onAuthStateChanged(auth, (user) => user && wake());
  return () => {
    window.removeEventListener('online', wake);
    document.removeEventListener('visibilitychange', onVisible);
    stopAuth();
    clearTimeout(timer);
  };
};

/** Everything of this person that still waits, oldest first. */
export const waitingItems = async (uid = auth.currentUser?.uid) => (uid ? db.outbox.where({ uid }).sortBy('id') : []);

/**
 * Before signing out: a last try to send. What cannot be sent now waits on this
 * device until the same person signs in again; copies of lists are removed.
 */
export const prepareSignOut = async (uid?: string) => {
  if (!uid) {return;}
  await Promise.race([flushOutbox(), new Promise((resolve) => setTimeout(resolve, 3000))]).catch(() => {});
  await Promise.all([db.cache.clear(), db.userData.clear(), db.projectData.clear()]);
};

/** After an account is deleted nothing of it stays on this device. */
export const forgetPerson = async (uid: string) => {
  await db.outbox.where({ uid }).delete();
  const known = (await indexedDB.databases?.()) || [];
  known.forEach(({ name }) => {
    if (name?.startsWith('zync-note-')) {indexedDB.deleteDatabase(name);}
  });
};
