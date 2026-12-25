/**
 * @fileoverview taskRoutes.js
 * @module taskRoutes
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
const { normalizeDoc } = require('../utils/normalize');
const { getInstallationOctokit } = require('../utils/githubInstallation');
const { createTask, defaultStep, loadProject } = require('../services/taskService');
const { RequestError } = require('../utils/requestError');
const { cleanTaskFields } = require('../utils/taskFields');

const getRepoCollaboratorLogins = async (octokit, owner, repo) => {
  const [collaborators, invitations] = await Promise.all([
    octokit.request('GET /repos/{owner}/{repo}/collaborators', { owner, repo, per_page: 100, affiliation: 'all' }),
    octokit.request('GET /repos/{owner}/{repo}/invitations', { owner, repo, per_page: 100 }).catch(() => ({ data: [] })),
  ]);
  return new Set(
    [
      ...(collaborators.data || []).map((person) => person.login),
      ...(invitations.data || []).map((invite) => invite.invitee?.login),
    ]
      .filter(Boolean)
      .map((login) => String(login).toLowerCase())
  );
};

/**
 * A note for the owner when the assignee cannot push to the linked repository.
 * It never blocks the task: plenty of work needs no code.
 */
const repoAccessWarning = async (project, assigneeUid) => {
  const { githubRepoOwner: owner, githubRepoName: repo } = project;
  if (!owner || !repo || assigneeUid === project.ownerUid) return null;
  const assignee = await User.findOne({ uid: assigneeUid }).select('displayName githubIntegration').lean();
  const username = assignee?.githubIntegration?.username;
  const name = assignee?.displayName || 'This person';
  if (!username) return `${name} has not connected GitHub, so their commits will not update this task.`;
  try {
    const logins = await getRepoCollaboratorLogins(await getInstallationOctokit(project.ownerUid), owner, repo);
    return logins.has(username.toLowerCase()) ? null : `${name} is not a collaborator on ${owner}/${repo} yet.`;
  } catch (error) {
    console.warn('[GitHub] Could not check collaborators:', error.message);
    return null;
  }
};

router.post('/assign', verifyToken, async (req, res) => {
  try {
    const { projectId, taskName, assignedUserId, assignedUserIds } = req.body || {};
    const requesterUid = req.user.uid;
    if (!projectId || typeof taskName !== 'string' || !taskName.trim()) {
      return res.status(400).json({ message: 'projectId and taskName are required' });
    }
    const candidates = Array.isArray(assignedUserIds) ? [...new Set(assignedUserIds.filter(Boolean))] : [];
    if (candidates.length > 1) return res.status(400).json({ message: 'Only one assignee is allowed' });
    const assigneeUid = assignedUserId || candidates[0];
    if (typeof assigneeUid !== 'string' || !assigneeUid) return res.status(400).json({ message: 'assignedUserId is required' });

    const fields = cleanTaskFields({ ...req.body, title: taskName });
    const project = await loadProject(projectId);
    if (project.ownerUid !== requesterUid) {
      return res.status(403).json({ message: 'Only the project owner can assign tasks here' });
    }

    const task = await createTask({
      app: req.app,
      project,
      step: await defaultStep(project),
      requesterUid,
      fields,
      assigneeUid,
      withCommitCode: true,
    });
    return res.status(200).json({
      message: 'Task created successfully.',
      warning: await repoAccessWarning(project, assigneeUid),
      commitCodes: [task.commitCode],
      tasks: [normalizeDoc(task)],
    });
  } catch (error) {
    if (error instanceof RequestError) return res.status(error.status).json({ message: error.message });
    return sendInternalError(res, error, 'Failed to assign task');
  }
});

module.exports = router;
