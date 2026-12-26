const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const axios = require('axios');
const { getApps, initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');

if (!getApps().length) {
  try {
    initializeApp({
      projectId: process.env.GCLOUD_PROJECT || process.env.VITE_FIREBASE_PROJECT_ID || 'demo-zync',
    });
  } catch (err) {
    console.warn('[linkedin] Firebase Admin init failed:', err.message);
  }
}

const LINKEDIN_CLIENT_ID = process.env.LINKEDIN_CLIENT_ID;
const LINKEDIN_CLIENT_SECRET = process.env.LINKEDIN_CLIENT_SECRET;

if (!LINKEDIN_CLIENT_ID) {
  console.log('[linkedin] LINKEDIN_CLIENT_ID not set — LinkedIn features disabled');
}

// If 'FRONTEND_URL' is not defined, it defaults to 'http://localhost:5173'.
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';

/** The login page, with a message for the person. */
const loginPage = (message) => `${FRONTEND_URL}/login?error=${encodeURIComponent(message)}`;

const STATE_COOKIE = 'linkedin_oauth_state';
const STATE_TTL_MS = 10 * 60 * 1000;

const readCookie = (req, name) => {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
};

const statesMatch = (a, b) => {
  if (!a || !b) return false;
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
};

router.get('/auth', (req, res) => {
  if (!LINKEDIN_CLIENT_ID || !LINKEDIN_CLIENT_SECRET) {
    return res.redirect(loginPage('Logging in with LinkedIn is not set up yet. Please use another way.'));
  }
  const redirectUri = `${req.protocol}://${req.get('host')}/api/linkedin/callback`;
  const scope = 'openid profile email';
  // This acts as a CSRF (Cross-Site Request Forgery) token, verified in the
  // callback to prevent malicious attacks. crypto.randomBytes is used because
  // Math.random() is predictable and could be guessed by an attacker.
  const state = crypto.randomBytes(16).toString('hex');

  // Bind the OAuth state to this browser (CSRF protection). It is verified in
  // the callback; without this check an attacker could log a victim into an
  // account of the attacker's choosing.
  res.cookie(STATE_COOKIE, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: STATE_TTL_MS,
    path: '/api/linkedin',
  });

  const authUrl = `https://www.linkedin.com/oauth/v2/authorization?response_type=code&client_id=${LINKEDIN_CLIENT_ID}&redirect_uri=${encodeURIComponent(redirectUri)}&state=${state}&scope=${encodeURIComponent(scope)}`;

  res.redirect(authUrl);
});

router.get('/callback', async (req, res) => {
  if (!LINKEDIN_CLIENT_ID || !LINKEDIN_CLIENT_SECRET) {
    return res.redirect(loginPage('Logging in with LinkedIn is not set up yet. Please use another way.'));
  }
  const { code, error, error_description, state } = req.query;
  const expectedState = readCookie(req, STATE_COOKIE);
  // One-time use: clear the cookie whatever the outcome.
  res.clearCookie(STATE_COOKIE, { path: '/api/linkedin' });

  if (!statesMatch(state, expectedState)) {
    return res.redirect(
      `${FRONTEND_URL}/login?error=${encodeURIComponent('Invalid login state, please try again')}`
    );
  }

  if (error) {
    return res.redirect(
      `${FRONTEND_URL}/login?error=${encodeURIComponent(error_description || error)}`
    );
  }

  if (!code) {
    return res.redirect(loginPage('LinkedIn did not send a login. Please try again.'));
  }

  // Reconstructs the 'redirectUri' exactly as it was sent in the initial authorization request.
  const redirectUri = `${req.protocol}://${req.get('host')}/api/linkedin/callback`;

  try {
    const tokenResponse = await axios.post(
      'https://www.linkedin.com/oauth/v2/accessToken',
      // LinkedIn's token endpoint expects parameters to be sent as `application/x-www-form-urlencoded` in the `params` object, not in the request body itself for this specific call.
      null,
      {
        params: {
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
          client_id: LINKEDIN_CLIENT_ID,
        },
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      }
    );

    const accessToken = tokenResponse.data.access_token;

    const userinfoResponse = await axios.get(
      'https://api.linkedin.com/v2/userinfo',
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      }
    );

    const profile = userinfoResponse.data;
    const email = profile.email;

    // Never attach a LinkedIn login to an existing account (matched by email)
    // unless LinkedIn itself says the address is verified.
    if (!email || profile.email_verified !== true) {
      return res.redirect(
        `${FRONTEND_URL}/login?error=${encodeURIComponent('LinkedIn email is not verified')}`
      );
    }
    const uid = `linkedin:${profile.sub}`;
    const displayName =
      profile.name || `${profile.given_name} ${profile.family_name}`;
    const photoURL = profile.picture;

    let userRecord;
    try {
      userRecord = await getAuth().getUserByEmail(email);
    } catch (error) {
      if (error.code === 'auth/user-not-found') {
        userRecord = await getAuth().createUser({
          uid: uid,
          email: email,
          emailVerified: true,
          displayName: displayName,
          photoURL: photoURL,
        });
      } else {
        // Re-throws any other authentication errors.
        throw error;
      }
    }

    const customToken = await getAuth().createCustomToken(userRecord.uid);

    res.redirect(`${FRONTEND_URL}/login?customToken=${customToken}`);
  } catch (err) {
    console.error('LinkedIn OAuth Error:', err);
    res.redirect(
      `${FRONTEND_URL}/login?error=${encodeURIComponent('LinkedIn Login Failed')}`
    );
  }
});

module.exports = router;