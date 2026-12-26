import { useEffect } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { getMessaging, getToken } from 'firebase/messaging';
import { apiRequest } from '@/lib/api-request';
import app, { auth } from '@/lib/firebase';

const VAPID_KEY = import.meta.env.VITE_FIREBASE_VAPID_KEY as string | undefined;
// Built from src/firebase-messaging-sw.js. It shows what arrives while Zync is closed.
const WORKER_URL = `${import.meta.env.BASE_URL}firebase-messaging-sw.js`;

// Some browsers have no push messages, and say so with an error.
const messaging = (() => {
  try {
    return getMessaging(app);
  } catch {
    return null;
  }
})();

export const pushAvailable = () =>
  Boolean(messaging && VAPID_KEY) && typeof Notification !== 'undefined' && 'serviceWorker' in navigator;

const registered = new Map<string, string>();

/** Tells the server which device to send notifications to. The person has allowed them already. */
export const registerPush = async (user: User) => {
  if (!pushAvailable() || Notification.permission !== 'granted') { return; }
  const token = await getToken(messaging!, {
    vapidKey: VAPID_KEY,
    serviceWorkerRegistration: await navigator.serviceWorker.register(WORKER_URL),
  });
  if (!token || registered.get(user.uid) === token) { return; }
  await apiRequest('/api/users/fcm-token', { method: 'POST', body: { token, platform: 'web' } });
  registered.set(user.uid, token);
};

/** After logging out, this device must not show messages of that person any more. */
export const forgetPush = async (uid?: string) => {
  const token = uid && registered.get(uid);
  if (!token) { return; }
  registered.delete(uid);
  await apiRequest('/api/users/fcm-token', { method: 'DELETE', body: { token } });
};

/** While the app is open, the live inbox (use-notifications) shows what arrives. */
export const usePushNotifications = () => {
  useEffect(() => onAuthStateChanged(auth, (user) => {
    if (user) { registerPush(user).catch((error) => console.warn('Push notifications are not registered:', error)); }
  }), []);
};
