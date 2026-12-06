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
const crypto = require('crypto');
const router = express.Router();
const bcrypt = require('bcryptjs');
const verifyToken = require('../middleware/authMiddleware');
const User = require('../models/User');
const Team = require('../models/Team');
const Project = require('../models/Project');
const { encrypt } = require('../utils/encryption');
const { sendZyncEmail } = require('../services/mailer');
const { appendRow } = require('../services/sheetLogger');
const { normalizeDoc, normalizeDocs } = require('../utils/normalize');
const { paginateArray, setPaginationHeaders } = require('../utils/pagination');
const {
  getNewUserRegistrationTemplate,
  getPhoneVerificationEmailHtml,
  getChatRequestEmailHtml,
  getAccountDeletionCodeEmailHtml,
} = require('../utils/emailTemplates');
const { deleteCloudinaryAsset } = require('../services/cloudinaryService');
const { resolveIp } = require('../services/geoService');
const cache = require('../utils/cache');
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

const wasUserInsertedFromUpsertResult = (result) => {
  const lastErrorObject = result?.lastErrorObject;
  if (!lastErrorObject) return false;

  if (Object.prototype.hasOwnProperty.call(lastErrorObject, 'upserted')) {
    return Boolean(lastErrorObject.upserted);
  }

  if (
    Object.prototype.hasOwnProperty.call(lastErrorObject, 'updatedExisting')
  ) {
    return lastErrorObject.updatedExisting === false;
  }

  return false;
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

const sendVerificationEmail = async (email, code) => {
  return sendZyncEmail(
    email,
    'Phone Verification Code',
    getPhoneVerificationEmailHtml({ code }),
    `Your verification code is: ${code}`
  );
};



router.get('/me', verifyToken, async (req, res) => {
  try {
    const cacheKey = `user:me:${req.user.uid}`;

    const cached = await cache.getJson(cacheKey);
    if (cached) return res.json(cached);

    const user = await User.findOne({ uid: req.user.uid })
      .select(
        '-githubIntegration.accessToken -googleIntegration.accessToken -googleIntegration.refreshToken -deleteConfirmationCode -deleteConfirmationExpires -phoneVerificationCode -phoneVerificationCodeExpires'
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

router.post('/sync', verifyToken, async (req, res) => {
  const {
    uid: bodyUid,
    email,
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
    const safeEmail = email || existingUser?.email;
    if (!safeEmail) {
      return res
        .status(400)
        .json({ message: 'Email is required to sync user profile' });
    }

    let finalDisplayName = displayName;
    if (!finalDisplayName && safeEmail) {
      finalDisplayName = safeEmail.split('@')[0];
    }

    const updateData = {
      email: safeEmail,
      status: 'online',
      lastSeen: new Date(),
    };
    if (finalDisplayName) updateData.displayName = finalDisplayName;
    if (photoURL) updateData.photoURL = photoURL;
    if (phoneNumber !== undefined) updateData.phoneNumber = phoneNumber;
    if (firstName) updateData.firstName = firstName;
    if (lastName) updateData.lastName = lastName;
    if (timezone) updateData.timezone = timezone;

    const user = await User.findOneAndUpdate(
      { uid },
      {
        $set: updateData,
        $setOnInsert: {
          uid,
          displayName: finalDisplayName || 'User',
          firstName: firstName || null,
          lastName: lastName || null,
          photoURL: photoURL || null,
          phoneNumber: phoneNumber || null,
          status: 'online',
          lastSeen: new Date(),
          createdAt: new Date(),
          welcomeNotificationSent: true,
        },
      },
      {
        upsert: true,
        new: true,
        lean: true,
        setDefaultsOnInsert: true,
      }
    );

    const isNewUserInsert = !existingUser || wasUserInsertedFromUpsertResult(user);

    if (isNewUserInsert) {
      console.log(
        `[SYNC] Sending welcome notifications for newly inserted user: ${uid} (${email})`
      );

      dispatchNewUserNotifications({
        displayName: finalDisplayName,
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
    res.status(200).json({ ...normalizeDoc(user), teamId: teamInfo });
  } catch (error) {
    console.error('Error syncing user:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.post('/sync-github', verifyToken, async (req, res) => {
  const { accessToken, username, firebaseUid } = req.body;
  const uid = req.user?.uid || firebaseUid;

  if (!accessToken) {
    return res.status(400).json({ message: 'GitHub Access Token is required' });
  }

  try {
    const encryptedToken = encrypt(accessToken);

    const user = await User.findOneAndUpdate(
      { uid },
      {
        $set: {
          githubIntegration: {
            connected: true,
            accessToken: encryptedToken,
            username: username,
            connectedAt: new Date().toISOString(),
          },
        },
      },
      {
        returnDocument: 'after',
        lean: true,
        select:
          '-githubIntegration.accessToken -deleteConfirmationCode -deleteConfirmationExpires -phoneVerificationCode -phoneVerificationCodeExpires',
      }
    );

    if (!user) {
      return res
        .status(404)
        .json({ message: 'User not found in database. Please refresh.' });
    }

    cache.invalidate(`user:me:${uid}`);
    res.json({
      message: 'GitHub account linked successfully',
      user: normalizeDoc(user),
    });
  } catch (error) {
    console.error('Error syncing GitHub data:', error);
    res
      .status(500)
      .json({ message: 'Server error updating GitHub integration' });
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

router.get('/search', verifyToken, async (req, res) => {
  const rawQuery = req.query.query;
  if (typeof rawQuery !== 'string' || !rawQuery.trim()) return res.json([]);
  // Escape user input (a bare '(' used to 500, and crafted patterns can burn DB CPU)
  // and cap its length.
  const query = rawQuery.trim().slice(0, 64);

  try {
    const currentUserUid = req.user.uid;
    const searchLower = escapeRegExp(query.toLowerCase());

    const users = await User.find({
      uid: { $ne: currentUserUid },
      $or: [
        { displayName: { $regex: searchLower, $options: 'i' } },
        { email: { $regex: searchLower, $options: 'i' } },
        { firstName: { $regex: searchLower, $options: 'i' } },
        { lastName: { $regex: searchLower, $options: 'i' } },
      ],
    })
      .select('uid displayName email photoURL status lastSeen teamMemberships')
      .limit(200)
      .lean();

    const { items, pagination } = paginateArray(
      normalizeDocs(users),
      req.query,
      { defaultLimit: 20, maxLimit: 100 }
    );
    setPaginationHeaders(res, pagination);

    res.json(items);
  } catch (error) {
    console.error('Error searching users:', error);
    res.status(500).json({ message: 'Server error during search' });
  }
});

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
    )).catch((e) => console.error('[mail] background send failed:', e && e.message));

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
      const users = await User.find({ uid: { $in: team.members } })
        .sort({ lastSeen: -1 })
        .select(
          '-githubIntegration.accessToken -deleteConfirmationCode -deleteConfirmationExpires -phoneVerificationCode -phoneVerificationCodeExpires'
        )
        .lean();
      const { items, pagination } = paginateArray(
        normalizeDocs(users),
        req.query
      );
      setPaginationHeaders(res, pagination);
      return res.status(200).json(items);
    }

    const relatedUids = new Set(currentUser.connections || []);

    const [allMyTeams, ownedTeams, myProjects, ownedProjects] = await Promise.all([
      Team.find({ members: req.user.uid }).lean(),
      Team.find({ ownerId: req.user.uid }).lean(),
      Project.find({ team: req.user.uid }).lean(),
      Project.find({ ownerUid: req.user.uid }).lean(),
    ]);

    const uniqueTeams = [...allMyTeams, ...ownedTeams];
    uniqueTeams.forEach((t) => {
      if (t.members) t.members.forEach((m) => relatedUids.add(m));
    });

    const uniqueProjects = [...myProjects, ...ownedProjects];
    uniqueProjects.forEach((p) => {
      if (p.team) p.team.forEach((m) => relatedUids.add(m));
      if (p.ownerUid) relatedUids.add(p.ownerUid);
    });

    relatedUids.add(req.user.uid);

    const users = await User.find({ uid: { $in: Array.from(relatedUids) } })
      .select(
        '-githubIntegration.accessToken -deleteConfirmationCode -deleteConfirmationExpires -phoneVerificationCode -phoneVerificationCodeExpires'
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
        '-githubIntegration.accessToken -deleteConfirmationCode -deleteConfirmationExpires -phoneVerificationCode -phoneVerificationCodeExpires'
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
    res.status(200).json(normalizeDoc(user));
  } catch (error) {
    console.error('Error updating profile:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.post('/delete/request', verifyToken, async (req, res) => {
  const { uid } = req.body;

  if (req.user.uid !== uid) {
    return res.status(403).json({ message: 'Unauthorized' });
  }

  try {
    const user = await User.findOne({ uid }).lean();
    if (!user) return res.status(404).json({ message: 'User not found' });

    // Cryptographically secure 6-digit code (Math.random() is predictable).
    const code = String(crypto.randomInt(100000, 1000000));

    await User.updateOne(
      { uid },
      {
        $set: {
          deleteConfirmationCode: code,
          deleteConfirmationExpires: new Date(Date.now() + 10 * 60 * 1000),
        },
      }
    );

    await sendZyncEmail(
      user.email,
      'Account Deletion Verification Code',
      getAccountDeletionCodeEmailHtml({ code }),
      `Verification Code: ${code}`
    );

    res.status(200).json({ message: 'Verification code sent to email' });
  } catch (error) {
    console.error('Error requesting deletion:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.post('/delete/confirm', verifyToken, async (req, res) => {
  const { uid, code } = req.body;
  console.log(`[DELETE] Request to delete user: ${uid} with code: ${code}`);

  if (req.user.uid !== uid) {
    console.warn(
      `[DELETE] Unauthorized attempt by ${req.user.uid} to delete ${uid}`
    );
    return res.status(403).json({ message: 'Unauthorized' });
  }

  try {
    const user = await User.findOne({ uid }).lean();
    if (!user) {
      console.warn(`[DELETE] User not found: ${uid}`);
      return res.status(404).json({ message: 'User not found' });
    }

    if (user.deleteConfirmationCode !== code) {
      console.warn(`[DELETE] Invalid code for user ${uid}`);
      return res.status(400).json({ message: 'Invalid code' });
    }

    if (user.deleteConfirmationExpires < new Date()) {
      console.warn(`[DELETE] Code expired for user ${uid}`);
      return res.status(400).json({ message: 'Code expired' });
    }

    await Team.updateMany({ members: uid }, { $pull: { members: uid } });
    console.log(`[DELETE] Removed user ${uid} from teams`);


    if (user.photoURL) {
      try {
        await deleteCloudinaryAsset(user.photoURL);
        console.log(`[DELETE] Deleted profile photo for user: ${uid}`);
      } catch (deleteError) {
        console.warn(
          `[DELETE] Failed to delete profile photo for user ${uid}:`,
          deleteError.message
        );
      }
    }

    await User.deleteOne({ uid });
    cache.invalidate(`user:me:${uid}`);
    console.log(`[DELETE] User ${uid} deleted from database`);

    try {
      const { getAuth } = require('firebase-admin/auth');
      await getAuth().deleteUser(uid);
      console.log(
        `[DELETE] User ${uid} deleted from Firebase Auth (server-side)`
      );
    } catch (fbError) {
      console.error(
        `[DELETE] Failed to delete user from Firebase Auth:`,
        fbError.message
      );
    }

    res.status(200).json({ message: 'User deleted successfully' });
  } catch (error) {
    console.error('Error confirming deletion:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// NOTE: Previously unauthenticated — anyone could set an arbitrary phone
// number on any user record. Now requires a valid token and operates only on
// the authenticated user.
router.post('/verify-phone/request', verifyToken, async (req, res) => {
  const uid = req.user.uid;
  const { phoneNumber } = req.body;
  try {
    const user = await User.findOne({ uid }).lean();
    if (!user) return res.status(404).json({ message: 'User not found' });

    // Cryptographically secure 6-digit code (Math.random() is predictable).
    const code = String(crypto.randomInt(100000, 1000000));

    await User.updateOne(
      { uid },
      {
        $set: {
          phoneVerificationCode: code,
          phoneVerificationCodeExpires: new Date(Date.now() + 10 * 60 * 1000),
          phoneNumber: phoneNumber,
          isPhoneVerified: false,
        },
      }
    );

    cache.invalidate(`user:me:${uid}`);
    await sendVerificationEmail(user.email, code);

    res.status(200).json({ message: 'Verification code sent to email' });
  } catch (error) {
    console.error('Error requesting verification:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// NOTE: Now requires a valid token and operates only on the authenticated
// user (previously any uid could be passed in the body unauthenticated).
router.post('/verify-phone/confirm', verifyToken, async (req, res) => {
  const uid = req.user.uid;
  const { code } = req.body;
  try {
    const user = await User.findOne({ uid }).lean();
    if (!user) return res.status(404).json({ message: 'User not found' });

    if (user.phoneVerificationCode !== code) {
      return res.status(400).json({ message: 'Invalid code' });
    }

    if (user.phoneVerificationCodeExpires < new Date()) {
      return res.status(400).json({ message: 'Code expired' });
    }

    await User.updateOne(
      { uid },
      {
        $set: {
          isPhoneVerified: true,
          phoneVerificationCode: null,
          phoneVerificationCodeExpires: null,
        },
      }
    );

    cache.invalidate(`user:me:${uid}`);
    res.status(200).json({ message: 'Phone number verified successfully' });
  } catch (error) {
    console.error('Error verifying phone:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// --- Security PIN -----------------------------------------------------------
// PIN must be 4-6 digits. After PIN_MAX_ATTEMPTS wrong guesses the PIN is
// locked for PIN_LOCK_MS so it cannot be brute-forced (a 4-digit PIN only has
// 10,000 combinations, far more than the global IP rate limit stops).
const PIN_REGEX = /^\d{4,6}$/;
const PIN_MAX_ATTEMPTS = 5;
const PIN_LOCK_MS = 15 * 60 * 1000;

// Returns minutes remaining if the PIN is currently locked, otherwise 0.
const pinLockMinutes = (user) => {
  if (user.pinLockedUntil && user.pinLockedUntil.getTime() > Date.now()) {
    return Math.ceil((user.pinLockedUntil.getTime() - Date.now()) / 60000);
  }
  return 0;
};

// Checks a PIN guess and updates the failure counter atomically.
// Returns true on match; false on mismatch (after recording the failure).
const checkPinAttempt = async (user, candidate) => {
  const isMatch = await bcrypt.compare(String(candidate), user.securityPin);
  if (isMatch) {
    if (user.pinFailedAttempts || user.pinLockedUntil) {
      await User.updateOne(
        { uid: user.uid },
        { $set: { pinFailedAttempts: 0, pinLockedUntil: null } }
      );
    }
    return true;
  }
  const expired =
    user.pinLockedUntil && user.pinLockedUntil.getTime() <= Date.now();
  const attempts = (expired ? 0 : user.pinFailedAttempts || 0) + 1;
  const update =
    attempts >= PIN_MAX_ATTEMPTS
      ? { pinFailedAttempts: 0, pinLockedUntil: new Date(Date.now() + PIN_LOCK_MS) }
      : { pinFailedAttempts: attempts };
  await User.updateOne({ uid: user.uid }, { $set: update });
  return false;
};

router.post('/set-pin', verifyToken, async (req, res) => {
  const { newPin, currentPin } = req.body || {};
  try {
    if (typeof newPin !== 'string' || !PIN_REGEX.test(newPin)) {
      return res.status(400).json({ message: 'PIN must be 4-6 digits' });
    }
    const user = await User.findOne({ uid: req.user.uid }).select(
      '+securityPin +pinFailedAttempts +pinLockedUntil'
    );
    if (!user) return res.status(404).json({ message: 'User not found' });

    if (user.securityPin) {
      if (!currentPin) return res.status(400).json({ message: 'Current PIN required' });
      const locked = pinLockMinutes(user);
      if (locked) {
        return res
          .status(429)
          .json({ message: `Too many incorrect attempts. Try again in ${locked} minute(s).` });
      }
      if (!(await checkPinAttempt(user, currentPin))) {
        return res.status(401).json({ message: 'Invalid current PIN' });
      }
    }

    user.securityPin = await bcrypt.hash(newPin, 10);
    user.pinFailedAttempts = 0;
    user.pinLockedUntil = null;
    await user.save();

    res.json({ message: 'Security PIN updated successfully' });
  } catch (error) {
    console.error('Error setting PIN:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.post('/verify-pin', verifyToken, async (req, res) => {
  const { pin } = req.body || {};
  try {
    if (typeof pin !== 'string' || !pin) {
      return res.status(400).json({ message: 'PIN required' });
    }
    const user = await User.findOne({ uid: req.user.uid })
      .select('+securityPin +pinFailedAttempts +pinLockedUntil')
      .lean();
    if (!user) return res.status(404).json({ message: 'User not found' });

    if (!user.securityPin) return res.status(400).json({ message: 'Security PIN not set' });

    const locked = pinLockMinutes(user);
    if (locked) {
      return res
        .status(429)
        .json({ message: `Too many incorrect attempts. Try again in ${locked} minute(s).` });
    }

    if (!(await checkPinAttempt(user, pin))) {
      return res.status(401).json({ message: 'Invalid Security PIN' });
    }

    res.json({ message: 'Security PIN verified successfully', valid: true });
  } catch (error) {
    console.error('Error verifying PIN:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.post('/fcm-token', verifyToken, async (req, res) => {
  const { token, platform } = req.body;
  if (!token) {
    return res.status(400).json({ message: 'FCM token is required' });
  }
  try {
    const uid = req.user.uid;
    await User.updateOne(
      { uid },
      {
        $pull: { fcmTokens: { token } },
      }
    );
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
