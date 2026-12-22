/**
 * @fileoverview googleRoutes.js
 * @module googleRoutes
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
const calendar = require('../services/googleCalendar');
const { sendInternalError } = require('../utils/errorResponses');

const router = express.Router();

router.get('/calendar/status', verifyToken, async (req, res) => {
  try {
    res.json(await calendar.status(req.user.uid));
  } catch (error) {
    sendInternalError(res, error, 'Could not read the Google Calendar status');
  }
});

/** Step 1: the Google page where the person gives permission. */
router.post('/calendar/auth-url', verifyToken, (req, res) => {
  if (!calendar.isAvailable()) {
    return res.status(503).json({ message: 'Google Calendar is not set up on this server yet' });
  }
  return res.json({ url: calendar.authUrl(req.user.uid) });
});

/** Step 2: Google sent the person back to the app with a code. */
router.post('/calendar/connect', verifyToken, async (req, res) => {
  if (!calendar.isAvailable()) {
    return res.status(503).json({ message: 'Google Calendar is not set up on this server yet' });
  }
  try {
    const { uid } = req.user;
    const problem = await calendar.connect(uid, req.body || {});
    if (problem) return res.status(400).json({ message: problem });
    calendar.syncAll(uid).catch((err) => console.warn('[GoogleCalendar] First sync failed:', err.message));
    return res.json(await calendar.status(uid));
  } catch (error) {
    if (error?.response?.data?.error === 'invalid_grant') {
      return res.status(400).json({ message: 'This Google link was already used. Please try again.' });
    }
    return sendInternalError(res, error, 'Could not connect Google Calendar');
  }
});

router.delete('/disconnect', verifyToken, async (req, res) => {
  try {
    await calendar.disconnect(req.user.uid);
    res.json({ message: 'Google disconnected' });
  } catch (error) {
    sendInternalError(res, error, 'Could not disconnect Google');
  }
});

module.exports = router;
