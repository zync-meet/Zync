import type { IndexeddbPersistence } from 'y-indexeddb';

const LOCAL_LOAD_TIMEOUT_MS = 3000;

/** Resolves once the browser's copy is loaded, or soon after if storage is blocked. */
export const localCopyLoaded = (persistence: IndexeddbPersistence): Promise<void> =>
  new Promise((resolve) => {
    // The package's typings leave out its event emitter.
    const events = persistence as unknown as {
      synced: boolean;
      once: (event: 'synced', callback: () => void) => void;
    };
    if (events.synced) { resolve(); return; }
    const timer = setTimeout(resolve, LOCAL_LOAD_TIMEOUT_MS);
    events.once('synced', () => {
      clearTimeout(timer);
      resolve();
    });
  });
