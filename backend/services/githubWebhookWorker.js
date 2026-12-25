/**
 * @fileoverview githubWebhookWorker.js
 * @module githubWebhookWorker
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
const cache = require('../utils/cache');
const Project = require('../models/Project');
const User = require('../models/User');
const {
  DELIVERY_CATCHUP_BATCH_SIZE,
  DELIVERY_CATCHUP_MAX_BATCHES,
} = require('../config/freeTierLimits');
const { invalidateInstallationCaches, persistInstallationId } = require('../utils/githubInstallation');
const { findLinkedProjects } = require('../utils/githubRepoAccess');
const { emitToProjectMembers } = require('../utils/projectBroadcast');
const { handleCommits, handlePullRequest } = require('./githubTaskEvents');
const { handleIssueEvent } = require('./issueSyncService');

const isDebugWebhookEnabled =
  process.env.DEBUG_WEBHOOKS === 'true' || String(process.env.LOG_LEVEL || '').toLowerCase() === 'debug';

const debugWebhookLog = (...args) => {
  if (isDebugWebhookEnabled) console.log(...args);
};

const unique = (values) => [...new Set(values.filter(Boolean).map(String))];
const INSTALLED = ['created', 'unsuspend', 'new_permissions_accepted'];

const handleInstallation = async ({ action, installation }) => {
  if (!installation?.id) return { ignored: true, reason: 'installation_event_without_id' };
  const login = installation.account?.login;
  const user =
    (await User.findOne({ 'githubIntegration.installationId': String(installation.id) }).lean()) ||
    (login ? await User.findOne({ 'githubIntegration.username': String(login) }).lean() : null);
  if (!user) return { ignored: true, reason: 'installation_event_user_not_found' };

  if (action === 'deleted') {
    await User.updateOne(
      { uid: user.uid },
      { $set: { githubIntegration: { ...user.githubIntegration, installationId: null } } }
    );
  } else if (INSTALLED.includes(action)) {
    await persistInstallationId(user.uid, installation.id);
  }
  await invalidateInstallationCaches(user.uid);
  return { processed: true, action: `installation_${action}` };
};

const handlePush = async ({ app, projects, payload, deliveryId }) => {
  const { commits, repository, sender } = payload;
  if (!Array.isArray(commits) || commits.length === 0) return { ignored: true, reason: 'no_commits' };
  const kept = commits.slice(0, DELIVERY_CATCHUP_BATCH_SIZE * DELIVERY_CATCHUP_MAX_BATCHES);
  const changedFiles = unique(kept.flatMap((commit) => [...(commit.added || []), ...(commit.modified || []), ...(commit.removed || [])]));
  const now = new Date();

  for (const project of projects) {
    const linked = await handleCommits({ app, project, payload: { ...payload, commits: kept } });
    const summary = linked.tasks > 0
      ? `${linked.commits} commit(s) linked to ${linked.tasks} task(s)`
      : 'No commit was linked to a task';
    await Project.updateOne(
      { _id: project._id },
      {
        $set: {
          lastWebhookEventAt: now,
          lastWebhookCommitCount: kept.length,
          lastWebhookCommitShas: unique(kept.map((commit) => commit.id)),
          lastWebhookChangedFiles: changedFiles,
          lastWebhookPusher: sender?.login || null,
          lastWebhookAiSummary: summary,
          lastWebhookAiTaskMentions: linked.tasks,
          lastWebhookAiAnalyzedCommits: kept.length,
          lastWebhookDeliveryId: String(deliveryId || ''),
        },
      }
    );
    emitToProjectMembers(app.get('io'), project, 'projectUpdate', {
      projectId: String(project._id),
      eventType: 'github_push_aggregated',
      summary: {
        projectName: project.name,
        repository: repository?.full_name || null,
        commitCount: kept.length,
        changedFiles,
        pusher: sender?.login || null,
        aiSummary: summary,
        processedAt: now.toISOString(),
      },
    });
  }
  return {
    processed: true,
    projectId: String(projects[0]._id),
    commitCount: kept.length,
    changedFilesCount: changedFiles.length,
    droppedCommits: commits.length - kept.length,
  };
};

const forEachProject = async (projects, action, work) => {
  const results = [];
  for (const project of projects) results.push(await work(project));
  const touched = results.some((result) => result && result !== 'ignored');
  return touched ? { processed: true, action, results } : { ignored: true, reason: `${action}_without_effect`, results };
};

const processGithubWebhookJob = async ({ deliveryId, event, payload, getIo, getTaskIO }) => {
  if (event === 'installation' || event === 'installation_repositories') return handleInstallation(payload || {});
  if (!['push', 'pull_request', 'issues', 'member', 'repository'].includes(event)) {
    return { ignored: true, reason: `event_${event || 'unknown'}_ignored` };
  }

  const projects = await findLinkedProjects(payload?.repository, payload?.installation?.id);
  if (projects.length === 0) return { ignored: true, reason: 'no_linked_project' };
  const sockets = { io: getIo, taskIO: getTaskIO };
  const app = { get: (name) => sockets[name]?.() || null };
  debugWebhookLog(`[GitHub Worker] ${event} ${payload.action || ''} (${deliveryId}) for ${projects.length} project(s)`);

  if (event === 'push') return handlePush({ app, projects, payload, deliveryId });
  if (event === 'pull_request') {
    return forEachProject(projects, 'pull_request', (project) => handlePullRequest({ app, project, payload }));
  }
  if (event === 'issues') {
    return forEachProject(projects, 'issue', (project) => handleIssueEvent({ app, project, payload }));
  }
  if (event === 'member' && payload.action === 'added') {
    return forEachProject(projects, 'member_added', async (project) => {
      await cache.invalidate(`collaborator-assignees:${project._id}:${project.ownerUid}`, `projects:${project.ownerUid}`);
      return true;
    });
  }
  if (event === 'repository' && payload.action === 'deleted') {
    // The repository is gone, but the project and its tasks still belong to the team.
    return forEachProject(projects, 'repository_deleted', async (project) => {
      await Project.updateOne({ _id: project._id }, { $set: { githubDisconnectedAt: new Date(), githubIssueSync: false } });
      await cache.invalidate(...[project.ownerUid, ...(project.team || [])].map((uid) => `projects:${uid}`));
      await invalidateInstallationCaches(project.ownerUid);
      return true;
    });
  }
  return { ignored: true, reason: `${event}_${payload.action}_ignored` };
};

module.exports = { processGithubWebhookJob };
