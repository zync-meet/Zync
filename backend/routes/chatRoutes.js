/**
 * @fileoverview chatRoutes.js
 * @module chatRoutes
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
const mongoose = require('mongoose');
const verifyToken = require('../middleware/authMiddleware');
const chatService = require('../services/chatService');
const { handleErrors } = require('../utils/requestError');

const router = express.Router();

router.use(verifyToken, (req, res, next) => {
  if (mongoose.connection.readyState !== 1) return res.status(503).json({ message: 'Database not available' });
  next();
});

const answer = (action) =>
  handleErrors(async (req, res) => {
    res.json((await action(req.user.uid, req)) ?? { ok: true });
  });

router.get('/', answer((uid) => chatService.listChats(uid)));
router.get('/unread-count', answer(async (uid) => ({ count: await chatService.unreadCount(uid) })));
router.get('/search', answer((uid, { query }) => chatService.search(uid, query.q, query.chatId)));
router.get('/history/:chatId', answer((uid, { params, query }) => chatService.history(uid, params.chatId, query)));

router.post('/groups', answer((uid, { body }) => chatService.createGroup(uid, body)));

router.patch('/messages/:id', answer((uid, { params, body }) => chatService.edit(uid, params.id, body?.text)));
router.delete('/messages/:id', answer((uid, { params }) => chatService.remove(uid, params.id)));
router.post('/messages/:id/reactions', answer((uid, { params, body }) => chatService.react(uid, params.id, body?.emoji)));
router.post('/messages/:id/join', answer((uid, { params }) => chatService.joinProject(uid, params.id)));

router.get('/:chatId/files', answer((uid, { params }) => chatService.sharedFiles(uid, params.chatId)));
router.post('/:chatId/messages', answer((uid, { params, body }) => chatService.send(uid, params.chatId, body)));
router.post('/:chatId/read', answer((uid, { params }) => chatService.markRead(uid, params.chatId)));
router.post('/:chatId/clear', answer((uid, { params }) => chatService.clear(uid, params.chatId)));
router.patch('/:chatId', answer((uid, { params, body }) => chatService.renameGroup(uid, params.chatId, body?.name)));
router.post('/:chatId/members', answer((uid, { params, body }) => chatService.addMembers(uid, params.chatId, body?.uids)));
router.delete('/:chatId/members/:member', answer((uid, { params }) => chatService.removeMember(uid, params.chatId, params.member)));

module.exports = router;
