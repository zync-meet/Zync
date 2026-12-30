const { getFirestoreAdmin } = require('../services/firebaseAdmin');
const { getApps, initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');

if (!getApps().length) {

  getFirestoreAdmin();

  if (!getApps().length) {
    try {
      initializeApp({
        projectId: process.env.GCLOUD_PROJECT || process.env.VITE_FIREBASE_PROJECT_ID || 'demo-zync',
      });
      console.log('Initializing Firebase Admin with default credentials');
    } catch (error) {
      console.warn('Firebase Admin failed to initialize:', error.message);
    }
  }
}

const verifyToken = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    // Never log the header itself: it may contain a (mis-formatted) credential.
    return res.status(401).json({ message: 'Unauthorized: No token provided' });
  }

  const token = authHeader.split('Bearer ')[1];

  try {
    const decodedToken = await getAuth().verifyIdToken(token);
    req.user = {
      uid: decodedToken.uid,
      email: decodedToken.email,
      loggedInAt: decodedToken.auth_time,
      emailVerified: decodedToken.email_verified === true,
    };
    next();
  } catch (error) {
    // Expired tokens are normal: the app gets a new one and asks again.
    const expected = /^auth\/(id-token-expired|argument-error|invalid-id-token|id-token-revoked)$/.test(error?.code);
    console[expected ? 'debug' : 'error']('Error verifying token:', expected ? error.code : error);
    // 401 (not 403): the credentials are missing/invalid. Do not echo the
    // verifier's internal error text back to the client.
    return res.status(401).json({ message: 'Unauthorized: invalid or expired token' });
  }
};

module.exports = verifyToken;
