import { lazy, type ComponentType } from 'react';

const RELOADED = 'ZYNC-reloaded-for-update';

/**
 * A screen that is loaded when it is opened. After an update of Zync an open
 * tab may ask for a file that no longer exists: the page is then reloaded once.
 */
export const lazyView = <T extends ComponentType<any>>(load: () => Promise<{ default: T }>) =>
  lazy(async () => {
    try {
      const view = await load();
      sessionStorage.removeItem(RELOADED);
      return view;
    } catch (error) {
      if (navigator.onLine && !sessionStorage.getItem(RELOADED)) {
        sessionStorage.setItem(RELOADED, '1');
        window.location.reload();
        return new Promise<never>(() => {});
      }
      throw error;
    }
  });
