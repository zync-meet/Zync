/**
 * @fileoverview meetRoutes.js
 * @module meetRoutes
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
const router = express.Router();
const { sendInternalError } = require('../utils/errorResponses');
const verifyToken = require('../middleware/authMiddleware');
const User = require('../models/User');
const Project = require('../models/Project');
const { createInstantMeet } = require('../services/googleMeet');
const meetings = require('../services/meetingService');
const { canAccessProject } = require('../sockets/socketAccess');
const { normalizeDoc, normalizeDocs } = require('../utils/normalize');
const { paginateArray, setPaginationHeaders } = require('../utils/pagination');
const { RequestError } = require('../utils/requestError');

const handle = (action) => async (req, res) => {
  try {
    await action(req, res);
  } catch (error) {
    if (error instanceof RequestError) return res.status(error.status).json({ message: error.message });
    return sendInternalError(res, error, 'Server error');
  }
};

router.get('/user/:uid', verifyToken, handle(async (req, res) => {
  const { uid } = req.params;
  if (req.user.uid !== uid) {
    return res.status(403).json({ message: 'Unauthorized access to meeting history' });
  }
  const list = normalizeDocs(await meetings.listMeetings(uid));
  const { items, pagination } = paginateArray(list, req.query, { defaultLimit: 70, maxLimit: 100 });
  setPaginationHeaders(res, pagination);
  res.json(items);
}));

router.patch('/:meetingId', verifyToken, handle(async (req, res) => {
  res.json(normalizeDoc(await meetings.updateMeeting(req.params.meetingId, req.user.uid, req.body)));
}));

router.delete('/:meetingId', verifyToken, handle(async (req, res) => {
  await meetings.deleteMeeting(req.params.meetingId, req.user.uid);
  res.json({ message: 'Meeting deleted successfully' });
}));

router.post('/schedule', verifyToken, handle(async (req, res) => {
  const { title, description, startTime, endTime, participantIds } = req.body || {};
  const organizerId = req.user.uid;
  if (req.body?.organizerId && req.body.organizerId !== organizerId) {
    return res.status(403).json({ message: 'Unauthorized organizer' });
  }
  const times = meetings.cleanTimes(startTime, endTime);
  const participants = await meetings.loadParticipants(organizerId, participantIds);
  const organizer = await User.findOne({ uid: organizerId }).select('displayName').lean();
  const meeting = await meetings.createMeeting({
    title: meetings.cleanTitle(title || 'Scheduled Meeting'),
    description: meetings.cleanDescription(description),
    ...times,
    organizerId,
    organizerName: organizer?.displayName || 'Unknown',
    meetLink: await createInstantMeet(),
    status: 'scheduled',
    participants,
  });
  res.status(201).json(normalizeDoc(meeting));
}));

/** Starts a meeting right now. */
router.post('/invite', verifyToken, handle(async (req, res) => {
  const { senderId, receiverIds, projectId } = req.body || {};
  const organizerId = req.user.uid;
  if (organizerId !== senderId) return res.status(403).json({ message: 'Unauthorized sender' });
  if (projectId && (typeof projectId !== 'string' || !(await canAccessProject(organizerId, projectId)))) {
    return res.status(403).json({ message: 'You do not have access to this project' });
  }
  const sender = await User.findOne({ uid: organizerId }).select('displayName').lean();
  if (!sender) return res.status(404).json({ message: 'Sender not found' });
  const participants = await meetings.loadParticipants(organizerId, receiverIds);

  const meetLink = await createInstantMeet();
  const project = projectId
    ? await Project.findByIdAndUpdate(String(projectId), { $set: { meetLink } }, { returnDocument: 'after', lean: true })
    : null;
  const now = new Date();
  const meeting = await meetings.createMeeting({
    title: project?.name ? `Sync: ${project.name}` : 'Instant Meeting',
    description: 'Instant meeting started from dashboard',
    startTime: now,
    endTime: new Date(+now + 60 * 60 * 1000),
    reminderSentAt: now, // it has already started
    organizerId,
    organizerName: sender.displayName,
    meetLink,
    status: 'live',
    projectId: projectId || null,
    participants,
  });
  res.status(200).json({ message: 'Meeting created', meetingUrl: meetLink, meetingId: String(meeting._id) });
}));

module.exports = router;
