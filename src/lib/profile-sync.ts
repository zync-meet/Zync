import { updateProfile, type User } from 'firebase/auth';
import { API_BASE_URL } from '@/lib/utils';

const running = new Map<string, Promise<void>>();

const send = async (user: User, name?: string) => {
  const displayName = name || user.displayName || '';
  const [firstName, ...rest] = displayName.trim().split(/\s+/);
  const response = await fetch(`${API_BASE_URL}/api/users/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
    body: JSON.stringify({
      displayName,
      photoURL: user.photoURL,
      firstName: firstName || '',
      lastName: rest.join(' '),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }),
  });
  if (!response.ok) { throw new Error(`The profile could not be saved (${response.status})`); }
  // Accounts made with only an email address got their name later.
  const saved = await response.json();
  if (!user.displayName && !name && saved.displayName) { await updateProfile(user, { displayName: saved.displayName }); }
};

/**
 * Makes sure that the server has a profile for this login. It fills what is
 * empty there and never replaces what somebody chose in Settings.
 */
export const syncProfile = async (user: User, name?: string): Promise<void> => {
  const before = running.get(user.uid);
  // A name must not get lost behind a sync that started before it was known.
  if (before && !name) { return before; }
  const current = (before ?? Promise.resolve()).catch(() => undefined).then(() => send(user, name));
  running.set(user.uid, current);
  try {
    await current;
  } finally {
    if (running.get(user.uid) === current) { running.delete(user.uid); }
  }
};
