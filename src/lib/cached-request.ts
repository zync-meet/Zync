import { ApiError, apiRequest } from './api-request';
import { db } from './db';
import { auth } from './firebase';

/**
 * Loads something and keeps a copy on this device. When the server cannot be
 * reached, the copy is used, so a list stays readable without a connection.
 */
export const cachedRequest = async <T>(name: string, path: string): Promise<T> => {
  const uid = auth.currentUser?.uid;
  const id = `${uid}:${name}`;
  try {
    const value = await apiRequest<T>(path);
    if (uid) {db.cache.put({ id, uid, value }).catch((error) => console.warn('[Cache] Not kept:', error));}
    return value;
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) {throw error;}
    const kept = await db.cache.get(id).catch(() => undefined);
    if (!kept) {throw error;}
    return kept.value as T;
  }
};
