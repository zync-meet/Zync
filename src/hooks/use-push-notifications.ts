import { useEffect, useRef } from 'react';
import { auth, messaging, getToken } from '@/lib/firebase';
import { API_BASE_URL } from '@/lib/utils';

const VAPID_KEY = import.meta.env.VITE_FIREBASE_VAPID_KEY as string | undefined;

// The Firebase messaging SW is emitted at dist/assets/firebase-messaging-sw-*.js
// (built from src/firebase-messaging-sw.js). getToken() needs it registered
// so background notifications arrive.
const FIREBASE_SW_URL = new URL(
  import.meta.env.BASE_URL + 'firebase-messaging-sw.js',
  import.meta.url
);

async function registerFirebaseMessagingSw() {
  if (!('serviceWorker' in navigator)) { return; }
  try {
    const registration = await navigator.serviceWorker.register(FIREBASE_SW_URL);
    return registration;
  } catch (err) {
    console.warn('Firebase messaging SW registration failed:', err);
    return undefined;
  }
}

export const usePushNotifications = () => {
  const registeredTokenRef = useRef<string | null>(null);

  useEffect(() => {
    if (!messaging || !VAPID_KEY) { return; }

    const messagingInstance = messaging;

    const unsubscribeAuth = auth.onAuthStateChanged(async (user: any) => {
      if (!user) {
        registeredTokenRef.current = null;
        return;
      }

      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
        return;
      }

      try {
        const swRegistration = (await registerFirebaseMessagingSw()) || (await navigator.serviceWorker.ready);
        const token = await getToken(messagingInstance, {
          vapidKey: VAPID_KEY,
          serviceWorkerRegistration: swRegistration,
        });

        if (token && token !== registeredTokenRef.current) {
          registeredTokenRef.current = token;
          const firebaseToken = await user.getIdToken();
          await fetch(`${API_BASE_URL}/api/users/fcm-token`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${firebaseToken}`,
            },
            body: JSON.stringify({ token, platform: 'web' }),
          });
        }
      } catch (err) {
        console.warn('[PushNotifications] Failed to register FCM token:', err);
      }
    });

    // While the app is open, the live inbox (use-notifications) shows what arrives.
    return () => {
      unsubscribeAuth();
    };
  }, []);
};
