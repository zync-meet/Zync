import type { User } from 'firebase/auth';
import type { NavigateFunction } from 'react-router-dom';
import { API_BASE_URL } from '@/lib/utils';

/** Accounts younger than this see the welcome page once. */
const NEW_USER_WINDOW_MS = 48 * 60 * 60 * 1000;
const RETURN_TO = 'zync-return-to';
const welcomeDoneKey = (uid: string) => `zync_welcome_done_${uid}`;

/** Remembers the page somebody wanted to open before they were asked to log in. */
export function rememberPage(path: string): void {
  try {
    sessionStorage.setItem(RETURN_TO, path);
  } catch {
    // Without storage they start at the dashboard.
  }
}

function takeRememberedPage(): string | null {
  try {
    const path = sessionStorage.getItem(RETURN_TO);
    sessionStorage.removeItem(RETURN_TO);
    return path && /^\/(?!\/)/.test(path) ? path : null;
  } catch {
    return null;
  }
}

async function isNewAccount(user: User): Promise<boolean> {
  let created = Date.parse(user.metadata.creationTime || '');
  try {
    const response = await fetch(`${API_BASE_URL}/api/users/me`, {
      headers: { Authorization: `Bearer ${await user.getIdToken()}` },
      signal: AbortSignal.timeout(5000),
    });
    // No profile yet (404) means that the account was just made.
    if (response.ok) { created = Date.parse((await response.json()).createdAt) || created; }
  } catch {
    // A sleeping server must not keep anybody at the login page.
  }
  return Date.now() - created < NEW_USER_WINDOW_MS;
}

/** After logging in: the page they came for, the welcome page once, or the dashboard. */
export async function postLoginRedirect(navigate: NavigateFunction, user: User): Promise<void> {
  const page = takeRememberedPage();
  if (page) {
    navigate(page, { replace: true });
    return;
  }
  let done: string | null = null;
  try {
    done = localStorage.getItem(welcomeDoneKey(user.uid));
  } catch {
    // Shown again at worst.
  }
  navigate(!done && (await isNewAccount(user)) ? '/welcome' : '/dashboard', { replace: true });
}

export function markWelcomeComplete(uid: string): void {
  try {
    localStorage.setItem(welcomeDoneKey(uid), '1');
  } catch {
    // Shown again at worst.
  }
}
