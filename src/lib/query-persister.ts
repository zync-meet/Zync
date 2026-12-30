import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister';

/**
 * Persister for TanStack Query using localStorage.
 * This works in both Web and Electron environments.
 */
export const queryPersister = createSyncStoragePersister({
  // Directs the persister to use the synchronous window.localStorage API for persistent data storage across sessions.
  storage: window.localStorage,
  key: 'ZYNC_QUERY_CACHE',
});

/**
 * Clears the query cache from localStorage.
 * Should be called on logout.
 */
export const clearQueryCache = () => {
  // Directly removes the specific cache item from localStorage using the same key defined in the persister.
  window.localStorage.removeItem('ZYNC_QUERY_CACHE');
};
