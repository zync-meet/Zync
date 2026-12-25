import { lazy, type ComponentType } from 'react';

const RELOADED = 'ZYNC-reloaded-for-update';

/**
 * A screen that is loaded when it is opened. After an update of Zync an open
 * tab may ask for a file that no longer exists: the page is then reloaded once.
 */
export const lazyView = <T extends ComponentType<any>>(load: () => Promise<{ default: T }>) =>
  lazy(async () => {
    try {
      return await load();
    } catch (error) {
      const lately = Date.now() - Number(sessionStorage.getItem(RELOADED)) < 5 * 60 * 1000;
      if (navigator.onLine && !lately) {
        sessionStorage.setItem(RELOADED, String(Date.now()));
        window.location.reload();
        return new Promise<never>(() => {});
      }
      throw error;
    }
  });
