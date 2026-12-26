/**
 * EDUCATIONAL COMMENT: What and Why
 * What: Initializes and provides access to the Firebase Admin SDK and Firestore database instance.
 * Why: Ensures that Firebase is initialized exactly once per backend lifecycle (singleton pattern) using secure credentials, avoiding initialization errors during hot reloads or multiple invocations.
 */
const { initializeApp, cert, getApps } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

let firestoreInstance = null;
let attemptedInit = false;

const parseServiceAccount = () => {
  const raw = process.env.GCP_SERVICE_ACCOUNT_KEY;
  if (!raw) return null;

  let normalized = raw.trim();
  if (
    (normalized.startsWith("'") && normalized.endsWith("'")) ||
    (normalized.startsWith('"') && normalized.endsWith('"'))
  ) {
    normalized = normalized.slice(1, -1);
  }

  const parsed = JSON.parse(normalized);
  if (parsed?.private_key && typeof parsed.private_key === 'string') {
    parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
  }
  return parsed;
};

const getFirestoreAdmin = () => {
  if (firestoreInstance) return firestoreInstance;
  if (attemptedInit) return null;

  attemptedInit = true;
  try {
    const serviceAccount = parseServiceAccount();
    if (!serviceAccount) {
      console.warn('[FirebaseAdmin] GCP_SERVICE_ACCOUNT_KEY not set; Firestore sync disabled.');
      return null;
    }

    if (!getApps().length) {
      const projectId =
        serviceAccount.project_id ||
        process.env.GCLOUD_PROJECT ||
        process.env.VITE_FIREBASE_PROJECT_ID ||
        'demo-zync';

      let credential;
      try {
        if (serviceAccount.private_key && serviceAccount.client_email) {
          credential = cert(serviceAccount);
        }
      } catch (certError) {
        console.warn('[FirebaseAdmin] cert() initialization skipped (using emulator mode):', certError.message);
      }

      initializeApp({
        ...(credential ? { credential } : {}),
        projectId,
      });
    }

    firestoreInstance = getFirestore();
    return firestoreInstance;
  } catch (error) {
    console.error('[FirebaseAdmin] Failed to initialize firebase-admin:', error);
    return null;
  }
};

module.exports = { getFirestoreAdmin };
