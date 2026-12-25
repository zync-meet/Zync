/**
 * @fileoverview userRoutes.js
 * @module userRoutes
 *
 * ============================================================================
 * ZYNC ENTERPRISE ARCHITECTURE DOCUMENTATION
 * ============================================================================
 *
 * 1. ARCHITECTURAL CONTEXT
 * ----------------------------------------------------------------------------
 * This module is a critical component of the Zync platform's Server-Side API & Business Logic Layer.
 * It is designed to operate within a highly scalable, distributed micro-services
 * or monolithic-hybrid architecture. The logic contained within this file has 
 * been strictly organized to adhere to SOLID principles, ensuring maintainability,
 * scalability, and ease of testing.
 *
 * 2. SECURITY CONSIDERATIONS
 * ----------------------------------------------------------------------------
 * - Data Sanitization: All inputs processed by this module must be sanitized
 *   to prevent Cross-Site Scripting (XSS) and SQL/NoSQL Injection attacks.
 * - Authentication: If this module handles sensitive user data, it assumes
 *   that the calling context has already verified the user's JWT or session token.
 * - Rate Limiting: High-frequency operations triggered by this file should be
 *   subject to API rate limiting to prevent Denial of Service (DoS) attacks.
 * - PII Handling: Personally Identifiable Information (PII) must never be
 *   logged in plaintext by this module.
 *
 * 3. PERFORMANCE & OPTIMIZATION
 * ----------------------------------------------------------------------------
 * - Time Complexity: Operations within this file are optimized for O(1) or O(n)
 *   where possible. Nested iterations should be strictly reviewed.
 * - Memory Management: Variables and closures should be properly scoped to 
 *   prevent memory leaks, especially in long-running Node.js processes or
 *   React component lifecycles.
 * - Caching: Redundant data fetching or heavy computations should leverage
 *   Redis (backend) or React Query / local state (frontend) caching mechanisms.
 *
 * 4. TESTING GUIDELINES
 * ----------------------------------------------------------------------------
 * - Unit Tests: Every exported function or component in this file must have 
 *   accompanying unit tests covering at least 90% of the code paths.
 * - Mocking: External dependencies (APIs, databases, third-party libraries)
 *   must be mocked using Jest to ensure deterministic test results.
 * - Integration: This module should be tested in conjunction with its immediate
 *   dependencies to verify data flow integrity.
 *
 * 5. ERROR HANDLING STRATEGY
 * ----------------------------------------------------------------------------
 * - Graceful Degradation: If a non-critical subsystem fails, this module should
 *   catch the error and fallback to a safe default state rather than crashing.
 * - Logging: All unhandled exceptions must be logged to the central monitoring
 *   system (e.g., Sentry, Datadog) with full stack traces and context.
 * - User Feedback: Frontend components must provide clear, localized error
 *   messages to the user without exposing sensitive technical details.
 *
 * 6. STATE MANAGEMENT (FRONTEND SPECIFIC)
 * ----------------------------------------------------------------------------
 * - If this is a React component, avoid prop drilling by leveraging Context API
 *   or global state stores (Zustand/Redux) for deeply nested state.
 * - Side effects (useEffect) must carefully manage their dependency arrays to
 *   prevent infinite render loops.
 *
 * 7. DATABASE INTERACTIONS (BACKEND SPECIFIC)
 * ----------------------------------------------------------------------------
 * - Queries must be indexed and optimized. Avoid N+1 query problems by using
 *   Prisma's include/select capabilities effectively.
 * - Database transactions should be used for all multi-step write operations
 *   to ensure ACID compliance and data consistency.
 *
 * ============================================================================
 * @author Chitkul Lakshya <consolemaster.app@gmail.com>
 * @copyright Copyright (c) 2026 Zync Meet. All rights reserved.
 * @license AGPL-3.0-only
 * ============================================================================
 */
const express = require('express');
const chatService = require('../services/chatService');
const crypto = require('crypto');
const router = express.Router();
const { checkPin, setPin } = require('../services/securityPin');
const verifyToken = require('../middleware/authMiddleware');
const User = require('../models/User');
const Team = require('../models/Team');
const { sendZyncEmail } = require('../services/mailer');
const {
  PUBLIC_USER_FIELDS,
  OWN_USER_FIELDS,
  stripPrivateUserFields,
} = require('../utils/userFields');
const { isTeamMember } = require('../utils/teamAccess');
const { appendRow } = require('../services/sheetLogger');
const { normalizeDoc, normalizeDocs } = require('../utils/normalize');
const { paginateArray, setPaginationHeaders } = require('../utils/pagination');
const {
  getNewUserRegistrationTemplate,
  getChatRequestEmailHtml,
  getAccountDeletionCodeEmailHtml,
} = require('../utils/emailTemplates');
const { deleteAccount, previewDeletion } = require('../services/accountDeletion');
const { handleErrors, RequestError } = require('../utils/requestError');
const { resolveIp } = require('../services/geoService');
const { relatedUids } = require('../services/peopleService');
const cache = require('../utils/cache');
const { byEmail } = require('../utils/findByEmail');
const { escapeRegExp } = require('../utils/regexUtils');

const getNewUserAlertRecipients = () => {
  const recipients =
    process.env.NEW_USER_ALERT_RECIPIENTS ||
    process.env.SUPPORT_RECIPIENTS ||
    '';
  return recipients
    .split(',')
    .map((r) => r.trim())
    .filter(Boolean);
};

/** Two requests of a new user can both try to create the profile; the second one finds it. */
const saveProfile = async (uid, update) => {
  const save = () =>
    User.findOneAndUpdate({ uid }, update, {
      upsert: true,
      returnDocument: 'after',
      lean: true,
      setDefaultsOnInsert: true,
      includeResultMetadata: true,
    });
  const { value, lastErrorObject } = await save().catch((error) => {
    if (error.code !== 11000 || !error.keyPattern?.uid) throw error;
    return save();
  });
  return { user: value, isNew: lastErrorObject?.updatedExisting === false };
};

const dispatchNewUserNotifications = ({ displayName, email, uid }) => {
  const recipients = getNewUserAlertRecipients();

  if (recipients.length === 0) {
    console.warn(
      '[SYNC] NEW_USER_ALERT_RECIPIENTS/SUPPORT_RECIPIENTS not configured; skipping admin email notification'
    );
  } else {
    sendZyncEmail(
      recipients.join(','),
      '🚀 New User Joined ZYNC!',
      getNewUserRegistrationTemplate({
        name: displayName || 'N/A',
        email,
        uid,
      }),
      `New User Alert! Name: ${displayName || 'N/A'}, Email: ${email}`
    ).catch((err) => console.error('Failed to send admin notification:', err));
  }

  appendRow(displayName || 'N/A', email, new Date().toISOString()).catch(
    (err) => console.error('Failed to log user to Google Sheets:', err)
  );
};

router.get('/me', verifyToken, async (req, res) => {
  try {
    const cacheKey = `user:me:${req.user.uid}`;

    const cached = await cache.getJson(cacheKey);
    if (cached) return res.json(cached);

    const user = await User.findOne({ uid: req.user.uid })
      .select(
        OWN_USER_FIELDS
      )
      .lean();
    if (!user) return res.status(404).json({ message: 'User not found' });

    const teams = await Team.find({ members: user.uid }).lean();
    const teamInfo = teams.length > 0 ? normalizeDoc(teams[0]) : null;

    const result = { ...normalizeDoc(user), teamId: teamInfo };
    cache.setJson(cacheKey, result, 300);

    res.json(result);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
});

const text = (value, max = 500) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

router.post('/sync', verifyToken, async (req, res) => {
  const {
    uid: bodyUid,
    displayName,
    photoURL,
    phoneNumber,
    firstName,
    lastName,
    timezone,
  } = req.body;
  const uid = req.user.uid;

  if (bodyUid && bodyUid !== uid) {
    return res.status(403).json({ message: 'Unauthorized: UID mismatch' });
  }

  try {
    const existingUser = await User.findOne({ uid }).lean();
    // Only the verified token may set the email. It is used to find people when
    // sharing notes, so a client-supplied value would allow impersonation.
    const safeEmail = req.user.email || existingUser?.email;
    if (!safeEmail) {
      return res
        .status(400)
        .json({ message: 'Email is required to sync user profile' });
    }

    // What somebody chose in Settings stays. The login only fills what is empty.
    const emailName = safeEmail.split('@')[0];
    const chosen = existingUser?.displayName && existingUser.displayName !== emailName;
    const updateData = {
      email: safeEmail,
      emailVerified: req.user.emailVerified === true,
      status: 'online',
      lastSeen: new Date(),
    };
    if (!chosen) updateData.displayName = text(displayName, 80) || emailName;
    for (const [field, value] of Object.entries({ photoURL, firstName, lastName, phoneNumber })) {
      if (!existingUser?.[field] && text(value)) updateData[field] = text(value);
    }
    if (text(timezone)) updateData.timezone = text(timezone);

    const { user, isNew } = await saveProfile(uid, {
      $set: updateData,
      // Nothing that is also in $set: MongoDB refuses the whole update then.
      $setOnInsert: { welcomeNotificationSent: true },
    });

    if (isNew) {
      console.log(
        `[SYNC] Sending welcome notifications for newly inserted user: ${uid}`
      );

      dispatchNewUserNotifications({
        displayName: user.displayName,
        email: safeEmail,
        uid,
      });
    }


    if (!user.country) {
      const clientIp =
        req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip;
      resolveIp(clientIp)
        .then((geo) => {
          if (geo) {
            User.updateOne(
              { uid },
              {
                $set: {
                  country: geo.country,
                  countryCode: geo.countryCode,
                  city: geo.city,
                },
              }
            ).catch(() => {});
          }
        })
        .catch(() => {});
    }

    const teams = await Team.find({ members: user.uid }).lean();
    const teamInfo = teams.length > 0 ? normalizeDoc(teams[0]) : null;

    cache.invalidate(`user:me:${uid}`);
    res.status(200).json({ ...stripPrivateUserFields(normalizeDoc(user)), teamId: teamInfo });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'Another account already uses this email address. Please contact support.' });
    }
    console.error('Error syncing user:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.get('/detect-location', verifyToken, async (req, res) => {
  try {
    const clientIp =
      req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip;
    const geo = await resolveIp(clientIp);

    if (!geo) {
      return res.json({
        timezone: null,
        country: null,
        countryCode: null,
        city: null,
      });
    }


    const uid = req.user.uid;
    await User.updateOne(
      { uid },
      {
        $set: {
          country: geo.country,
          countryCode: geo.countryCode,
          city: geo.city,
        },
      }
    );
    cache.invalidate(`user:me:${uid}`);

    res.json(geo);
  } catch (error) {
    console.error('Error detecting location:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * Finds people to send a chat request to: by part of the name, or by the full
 * email address. Addresses are never shown, so nobody can collect them here.
 */
router.get('/search', verifyToken, handleErrors(async (req, res) => {
  const query = typeof req.query.query === 'string' ? req.query.query.trim().slice(0, 100) : '';
  if (query.length < 2) return res.json([]);
  const pattern = escapeRegExp(query);
  const users = await User.find({
    uid: { $ne: req.user.uid },
    $or: [
      { displayName: { $regex: pattern, $options: 'i' } },
      byEmail(query),
    ],
  })
    .select('uid displayName photoURL')
    .limit(20)
    .lean();
  res.json(users.map(({ uid, displayName, photoURL }) => ({ uid, displayName: displayName || 'Zync user', photoURL })));
}));

router.post('/chat-request', verifyToken, async (req, res) => {
  const { recipientId, message } = req.body;
  const senderUid = req.user.uid;

  try {
    const sender = await User.findOne({ uid: senderUid }).lean();
    const recipient = await User.findOne({ uid: recipientId }).lean();

    if (!recipient)
      return res.status(404).json({ message: 'Recipient not found' });

    const existingRequests = Array.isArray(recipient.chatRequests)
      ? recipient.chatRequests
      : [];
    const existingRequest = existingRequests.find(
      (r) => r.senderId === senderUid && r.status === 'pending'
    );
    if (existingRequest) {
      return res.status(400).json({ message: 'Request already sent' });
    }

    const newRequest = {
      senderId: senderUid,
      senderName: sender.displayName,
      senderEmail: sender.email,
      senderPhoto: sender.photoURL,
      message: message,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };

    // Atomic push + atomic de-dupe: only appends if there is no pending request from
    // this sender yet, so concurrent requests can't overwrite each other.
    const pushResult = await User.updateOne(
      {
        uid: recipientId,
        chatRequests: { $not: { $elemMatch: { senderId: senderUid, status: 'pending' } } },
      },
      { $push: { chatRequests: newRequest } }
    );
    if (pushResult && pushResult.matchedCount === 0) {
      return res.status(400).json({ message: 'Request already sent' });
    }

    Promise.resolve(sendZyncEmail(
      recipient.email,
      `New Chat Request from ${sender.displayName || 'a Zync User'}`,
      getChatRequestEmailHtml({
        senderName: sender.displayName || 'A Zync user',
        message: message || '',
      }),
      `New Chat Request from ${sender.displayName}: "${message}"`
    )).catch((e) => console.error('[mail] background send failed:', e));

    cache.invalidate(`user:me:${recipientId}`);
    res.json({ message: 'Chat request sent successfully' });
  } catch (error) {
    console.error('Chat request error:', error);
    res.status(500).json({ message: 'Failed to send chat request' });
  }
});

router.post('/chat-request/respond', verifyToken, async (req, res) => {
  const { senderId, status } = req.body;
  const recipientUid = req.user.uid;

  if (!['accepted', 'rejected'].includes(status)) {
    return res.status(400).json({ message: 'Invalid status' });
  }

  try {
    const [recipient, sender] = await Promise.all([
      User.findOne({ uid: recipientUid }).lean(),
      User.findOne({ uid: senderId }).lean(),
    ]);

    if (!recipient || !sender)
      return res.status(404).json({ message: 'User not found' });

    const chatRequests = Array.isArray(recipient.chatRequests)
      ? [...recipient.chatRequests]
      : [];
    const requestIndex = chatRequests.findIndex(
      (r) => r.senderId === senderId && r.status === 'pending'
    );
    if (requestIndex === -1) {
      return res.status(404).json({ message: 'Pending request not found' });
    }

    // Atomic updates (positional operator + $addToSet) instead of rewriting whole arrays.
    const recipientUpdate = { $set: { 'chatRequests.$.status': status } };
    if (status === 'accepted') recipientUpdate.$addToSet = { connections: senderId };
    const recipientResult = await User.updateOne(
      {
        uid: recipientUid,
        chatRequests: { $elemMatch: { senderId, status: 'pending' } },
      },
      recipientUpdate
    );
    if (recipientResult && recipientResult.matchedCount === 0) {
      return res.status(404).json({ message: 'Pending request not found' });
    }
    if (status === 'accepted') {
      await User.updateOne(
        { uid: senderId },
        { $addToSet: { connections: recipientUid } }
      );
      // What was written with the request becomes the first message of the chat.
      const { message } = chatRequests[requestIndex];
      if (message) {
        await chatService
          .send(senderId, chatService.directId(senderId, recipientUid), { text: String(message) })
          .catch((error) => console.error('[Chat] Could not add the request message:', error));
      }
    }

    res.json({ message: `Request ${status}` });
    cache.invalidate(`user:me:${recipientUid}`, `user:me:${senderId}`);
  } catch (error) {
    console.error('Error responding to request:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.post('/close-friends/toggle', verifyToken, async (req, res) => {
  const { friendId } = req.body;
  const uid = req.user.uid;

  try {
    if (typeof friendId !== 'string' || !friendId) {
      return res.status(400).json({ message: 'friendId is required' });
    }
    // Atomic toggle: try to remove first; if nothing was removed, add.
    const removed = await User.updateOne(
      { uid, closeFriends: friendId },
      { $pull: { closeFriends: friendId } }
    );
    if (removed && removed.modifiedCount > 0) {
      cache.invalidate(`user:me:${uid}`);
      return res.json({
        message: 'Removed from Close Friends',
        isCloseFriend: false,
      });
    }
    const added = await User.updateOne({ uid }, { $addToSet: { closeFriends: friendId } });
    if (added && added.matchedCount === 0) {
      return res.status(404).json({ message: 'User not found' });
    }
    cache.invalidate(`user:me:${uid}`);
    return res.json({
      message: 'Added to Close Friends',
      isCloseFriend: true,
    });
  } catch (error) {
    console.error('Error toggling close friend:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.get('/', verifyToken, async (req, res) => {
  try {
    const { teamId } = req.query;
    const currentUser = await User.findOne({ uid: req.user.uid }).lean();
    if (!currentUser)
      return res.status(404).json({ message: 'User not found' });

    if (teamId) {
      const team = await Team.findById(teamId).lean();
      if (!team) return res.status(404).json({ message: 'Team not found' });
      if (!isTeamMember(team, req.user.uid)) {
        return res.status(403).json({ message: 'You are not a member of this team' });
      }
      const users = await User.find({ uid: { $in: team.members } })
        .sort({ lastSeen: -1 })
        .select(
          PUBLIC_USER_FIELDS
        )
        .lean();
      const { items, pagination } = paginateArray(
        normalizeDocs(users),
        req.query
      );
      setPaginationHeaders(res, pagination);
      return res.status(200).json(items);
    }

    const related = await relatedUids(req.user.uid);
    related.add(req.user.uid);

    const users = await User.find({ uid: { $in: Array.from(related) } })
      .select(
        PUBLIC_USER_FIELDS
      )
      .sort({ lastSeen: -1 })
      .lean();
    const { items, pagination } = paginateArray(
      normalizeDocs(users),
      req.query
    );
    setPaginationHeaders(res, pagination);
    res.status(200).json(items);
  } catch (error) {
    console.error('Error fetching users:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// NOTE: These routes were previously unauthenticated — anyone could read or
// modify ANY user record by guessing a Firebase uid (profile/phone/email/
// integration takeover). They now require a valid token AND ownership of the
// target uid.
router.get('/:uid', verifyToken, async (req, res) => {
  try {
    if (req.params.uid !== req.user.uid) {
      return res.status(403).json({ message: 'Unauthorized: can only view your own profile' });
    }
    const user = await User.findOne({ uid: req.params.uid })
      .select(
        OWN_USER_FIELDS
      )
      .lean();
    if (!user) return res.status(404).json({ message: 'User not found' });
    res.status(200).json(normalizeDoc(user));
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
});

// Only these profile fields may be changed through this endpoint. Everything
// else (isPhoneVerified, securityPin, connections, role, integrations, ...)
// is server-controlled and must never be settable by the client.
const PROFILE_UPDATE_FIELDS = [
  'displayName',
  'firstName',
  'lastName',
  'photoURL',
  'phoneNumber',
  'country',
  'countryCode',
  'city',
  'timezone',
];
const PROFILE_FIELD_MAX_LEN = 500;

router.put('/:uid', verifyToken, async (req, res) => {
  try {
    if (req.params.uid !== req.user.uid) {
      return res.status(403).json({ message: 'Unauthorized: can only update your own profile' });
    }
    const { uid } = req.params;
    const body = req.body && typeof req.body === 'object' ? req.body : {};

    const safeUpdates = {};
    for (const field of PROFILE_UPDATE_FIELDS) {
      if (!Object.prototype.hasOwnProperty.call(body, field)) continue;
      const value = body[field];
      if (value !== null && typeof value !== 'string') {
        return res.status(400).json({ message: `Invalid value for ${field}` });
      }
      if (typeof value === 'string' && value.length > PROFILE_FIELD_MAX_LEN) {
        return res.status(400).json({ message: `${field} is too long` });
      }
      safeUpdates[field] = value;
    }

    if (Object.keys(safeUpdates).length === 0) {
      return res.status(400).json({ message: 'No updatable fields provided' });
    }

    if (Object.prototype.hasOwnProperty.call(safeUpdates, 'phoneNumber')) {
      const existing = await User.findOne({ uid }).lean();
      if (existing && existing.phoneNumber !== safeUpdates.phoneNumber) {
        safeUpdates.isPhoneVerified = false;
        safeUpdates.phoneVerificationCode = null;
        safeUpdates.phoneVerificationCodeExpires = null;
      }
    }

    const user = await User.findOneAndUpdate(
      { uid },
      { $set: safeUpdates },
      { returnDocument: 'after', lean: true }
    );
    if (!user) return res.status(404).json({ message: 'User not found' });
    cache.invalidate(`user:me:${uid}`);
    res.status(200).json(stripPrivateUserFields(normalizeDoc(user)));
  } catch (error) {
    console.error('Error updating profile:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.get('/delete/preview', verifyToken, handleErrors(async (req, res) => {
  res.json(await previewDeletion(req.user.uid));
}));

router.post('/delete/request', verifyToken, handleErrors(async (req, res) => {
  const { uid } = req.user;
  const user = await User.findOne({ uid }).lean();
  if (!user) throw new RequestError(404, 'User not found');

  // Cryptographically secure 6-digit code (Math.random() is predictable).
  const code = String(crypto.randomInt(100000, 1000000));
  await User.updateOne(
    { uid },
    { $set: { deleteConfirmationCode: code, deleteConfirmationExpires: new Date(Date.now() + 10 * 60 * 1000) } }
  );
  const sent = await Promise.resolve(
    sendZyncEmail(
      user.email,
      'Account Deletion Verification Code',
      getAccountDeletionCodeEmailHtml({ code }),
      `Verification Code: ${code}`
    )
  ).catch(() => null);
  if (!sent) throw new RequestError(502, 'Could not send the email with the code. Please try again later.');
  res.json({ message: 'Verification code sent to email' });
}));

router.post('/delete/confirm', verifyToken, handleErrors(async (req, res) => {
  const { uid } = req.user;
  const { code } = req.body || {};
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw new RequestError(400, 'Invalid code');

  // Each code gives one try, so it cannot be guessed.
  const user = await User.findOneAndUpdate(
    { uid },
    { $set: { deleteConfirmationCode: null, deleteConfirmationExpires: null } },
    { returnDocument: 'before', lean: true }
  );
  if (!user) throw new RequestError(404, 'User not found');
  if (user.deleteConfirmationCode !== code) {
    throw new RequestError(400, 'Wrong code. Ask for a new one and try again.');
  }
  if (!(user.deleteConfirmationExpires > new Date())) throw new RequestError(400, 'This code is too old. Ask for a new one.');

  const { loginRemoved } = await deleteAccount(uid, { io: req.app.get('io') });
  res.json({ message: 'Account deleted', loginRemoved });
}));

router.post('/set-pin', verifyToken, handleErrors(async (req, res) => {
  const { newPin, currentPin } = req.body || {};
  // Whoever has just logged in again may replace a forgotten PIN.
  const loggedInNow = Date.now() / 1000 - (req.user.loggedInAt || 0) < 10 * 60;
  await setPin(req.user.uid, newPin, currentPin, loggedInNow);
  res.json({ message: 'Security PIN updated successfully' });
}));

router.post('/verify-pin', verifyToken, handleErrors(async (req, res) => {
  await checkPin(req.user.uid, req.body?.pin);
  res.json({ message: 'Security PIN verified successfully', valid: true });
}));

router.post('/fcm-token', verifyToken, async (req, res) => {
  const { token, platform } = req.body;
  if (!token) {
    return res.status(400).json({ message: 'FCM token is required' });
  }
  try {
    const uid = req.user.uid;
    // The device may have belonged to another person before.
    await User.updateMany({ 'fcmTokens.token': String(token) }, { $pull: { fcmTokens: { token: String(token) } } });
    await User.updateOne(
      { uid },
      {
        $addToSet: {
          fcmTokens: { token, platform: platform || 'web', updatedAt: new Date() },
        },
      }
    );
    res.status(200).json({ message: 'FCM token registered' });
  } catch (error) {
    console.error('Error registering FCM token:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.delete('/fcm-token', verifyToken, async (req, res) => {
  const { token } = req.body;
  if (!token) {
    return res.status(400).json({ message: 'FCM token is required' });
  }
  try {
    const uid = req.user.uid;
    await User.updateOne(
      { uid },
      { $pull: { fcmTokens: { token } } }
    );
    res.status(200).json({ message: 'FCM token removed' });
  } catch (error) {
    console.error('Error removing FCM token:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;
