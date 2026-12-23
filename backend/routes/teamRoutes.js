/**
 * @fileoverview teamRoutes.js
 * @module teamRoutes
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
// Imports the Express.js framework, which is used to build web applications and APIs.
const express = require('express');
const verifyToken = require('../middleware/authMiddleware');
const teams = require('../services/teamService');
const { paginateArray, setPaginationHeaders } = require('../utils/pagination');
const { handleErrors } = require('../utils/requestError');

const router = express.Router();
router.use(verifyToken);

const listOf = (load) =>
  handleErrors(async (req, res) => {
    const { items, pagination } = paginateArray(await load(req.user.uid), req.query);
    setPaginationHeaders(res, pagination);
    res.json(items);
  });

router.get('/owned', listOf(teams.listOwned));
router.get('/mine', listOf(teams.listMine));

router.post('/create', handleErrors(async (req, res) => {
  res.status(201).json(await teams.create(req.user.uid, req.body || {}));
}));
router.post('/join', handleErrors(async (req, res) => {
  res.json(await teams.requestToJoin(req.user.uid, req.body?.inviteCode));
}));
router.post('/invite', handleErrors(async (req, res) => {
  await teams.invite(req.user.uid, req.body || {});
  res.json({ message: 'Invitation sent successfully' });
}));

router.get('/:teamId/details', handleErrors(async (req, res) => {
  res.json(await teams.details(req.params.teamId, req.user.uid));
}));
router.get('/:teamId/activity', handleErrors(async (req, res) => {
  res.json(await teams.activity(req.params.teamId, req.user.uid, req.query));
}));
router.patch('/:teamId/name', handleErrors(async (req, res) => {
  res.json(await teams.rename(req.params.teamId, req.user.uid, req.body?.name));
}));
router.delete('/:teamId', handleErrors(async (req, res) => {
  await teams.remove(req.params.teamId, req.user.uid, req.body?.pin);
  res.json({ message: 'Team deleted successfully' });
}));

router.post('/:teamId/accept-member', handleErrors(async (req, res) => {
  res.json(await teams.acceptMember(req.params.teamId, req.user.uid, req.body?.userId));
}));
router.post('/:teamId/reject-member', handleErrors(async (req, res) => {
  res.json(await teams.declineMember(req.params.teamId, req.user.uid, req.body?.userId));
}));
router.delete('/:teamId/members/:memberUid', handleErrors(async (req, res) => {
  await teams.removeMember(req.params.teamId, req.user.uid, req.params.memberUid);
  res.json({ message: 'Member removed successfully' });
}));
router.post('/:teamId/leave', handleErrors(async (req, res) => {
  await teams.leave(req.params.teamId, req.user.uid);
  res.json({ message: 'Left team successfully' });
}));

router.post('/:teamId/promote-admin', handleErrors(async (req, res) => {
  res.json(await teams.setAdmin(req.params.teamId, req.user.uid, req.body?.userId, true));
}));
router.post('/:teamId/demote-admin', handleErrors(async (req, res) => {
  res.json(await teams.setAdmin(req.params.teamId, req.user.uid, req.body?.userId, false));
}));
router.post('/:teamId/transfer-ownership', handleErrors(async (req, res) => {
  await teams.transfer(req.params.teamId, req.user.uid, req.body || {});
  res.json({ message: 'Ownership transferred successfully' });
}));

module.exports = router;
