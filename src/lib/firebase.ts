import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';
import { getMessaging, getToken, onMessage } from 'firebase/messaging';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'mock_api_key',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'mock.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'mock_project_id',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'mock.appspot.com',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '123456789',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:123456789:web:mockappid',
};

if (!import.meta.env.VITE_FIREBASE_API_KEY) {
  console.warn('Firebase configuration secrets missing. Using mock fallback credentials for testing/CI.');
}

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();

const recaptchaSiteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY as string | undefined;
const isValidRecaptchaSiteKey = (key: string | undefined): key is string => {
  if (!key || key === '6Lc_your_site_key_here') {
    return false;
  }
  return key.startsWith('6L');
};

if (typeof window !== 'undefined' && isValidRecaptchaSiteKey(recaptchaSiteKey)) {
  initializeAppCheck(app, {
    provider: new ReCaptchaV3Provider(recaptchaSiteKey),
    isTokenAutoRefreshEnabled: true,
  });
}

export const auth = getAuth(app);

// Connect to local Firebase emulators when opt-in flag is enabled
if (import.meta.env.VITE_USE_FIREBASE_EMULATORS === '1') {
  const globalAny = globalThis as any;
  if (!globalAny.__ZYNC_FIREBASE_EMULATORS_CONNECTED__) {
    globalAny.__ZYNC_FIREBASE_EMULATORS_CONNECTED__ = true;
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  }
}

let messagingInstance: ReturnType<typeof getMessaging> | null;
try {
  messagingInstance = getMessaging(app);
} catch {
  messagingInstance = null;
}
export const messaging = messagingInstance;
export { getToken, onMessage };
export default app;
