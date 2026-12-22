/**
 * @fileoverview webhookRoutes.js
 * @module webhookRoutes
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
const { emitToProjectMembers } = require('../utils/projectBroadcast');
const express = require('express');
const router = express.Router();
const { sendInternalError } = require('../utils/errorResponses');
const verifyGithub = require('../middleware/verifyGithub');
const { analyzeCommit, filterCommitMessage } = require('../utils/commitAnalysisService');
const { findLinkedProject } = require('../services/githubWebhookWorker');
const { escapeRegExp } = require('../utils/regexUtils');
const ProjectTask = require('../models/ProjectTask');
const Step = require('../models/Step');
const Session = require('../models/Session');
const { normalizeDoc } = require('../utils/normalize');
const { getProjectWithSteps } = require('../utils/projectHelper');

const normalizeTaskStatus = (value) => String(value || '').trim().toLowerCase();
const COMMIT_CODE_REGEX = /\b\d{10}\b/g;

const extractCommitCodes = (message) => {
  const matches = String(message || '').match(COMMIT_CODE_REGEX);
  return [...new Set(matches || [])];
};

const computeStatusFromCommit = ({ fromStatus, hasOwnerGeneratedCommitCode }) => {
  const normalizedFrom = normalizeTaskStatus(fromStatus);

  if (hasOwnerGeneratedCommitCode) {
    return 'Done';
  }

  if (normalizedFrom === 'done' || normalizedFrom === 'pr raised') {
    return null;
  }

  return 'In Progress';
};

async function logTaskProgressActivity({ recipients, taskTitle, projectName, actorName, projectId, taskId, fromStatus, toStatus }) {
  const uniqueRecipients = [...new Set((recipients || []).filter(Boolean))];
  if (uniqueRecipients.length === 0) return;

  const now = new Date();
  await Session.insertMany(
    uniqueRecipients.map((uid) => ({
      userId: uid,
      startTime: now,
      endTime: now,
      duration: 0,
      activeDuration: 0,
      date: now.toISOString().split('T')[0],
      eventType: 'task-progressed',
      title: `Task moved to ${toStatus}: ${taskTitle}`,
      source: projectName || 'Tasks',
      actorName: actorName || 'GitHub',
      metadata: {
        projectId: String(projectId || ''),
        taskId: String(taskId || ''),
        projectName: projectName || null,
        fromStatus: fromStatus || null,
        toStatus: toStatus || null,
        trigger: 'commit',
      },
    }))
  );
}


// --- Delivery de-duplication -------------------------------------------------
// GitHub retries a delivery if it doesn't get a response within ~10s and users
// can re-deliver manually. Remember recent X-GitHub-Delivery ids so the same
// push is never applied twice. (Bounded + TTL so it can't grow forever.)
const DELIVERY_TTL_MS = 60 * 60 * 1000;
const DELIVERY_MAX_ENTRIES = 2000;
const seenDeliveries = new Map();

const markDeliveryIfNew = (deliveryId) => {
  const now = Date.now();
  for (const [id, ts] of seenDeliveries) {
    if (now - ts > DELIVERY_TTL_MS || seenDeliveries.size > DELIVERY_MAX_ENTRIES) {
      seenDeliveries.delete(id);
    } else {
      break; // Map preserves insertion order, so the rest are newer.
    }
  }
  if (seenDeliveries.has(deliveryId)) return false;
  seenDeliveries.set(deliveryId, now);
  return true;
};

const MAX_COMMITS_PER_PUSH = 50;

/**
 * Apply the commits of a push to the tasks of the project linked to the repo.
 *
 * Accuracy: tasks are looked up ONLY within the linked project's steps. The
 * previous version searched every project, so a "TASK-12" commit in one repo
 * could move a task in somebody else's project.
 *
 * Latency: the cheap regex/commit-code match runs first; the LLM (Groq) is only
 * consulted when neither finds a task reference.
 */
async function processPushCommits({ commits, repository, sender, io }) {
  const project = await findLinkedProject(repository);
  if (!project) {
    console.warn(
      `[Webhook] No project linked to repository ${repository?.full_name || repository?.id}; ignoring push`
    );
    return [];
  }

  const steps = await Step.find({ projectId: project._id }).select('_id').lean();
  const stepIds = steps.map((st) => st._id);
  if (stepIds.length === 0) return [];

  const results = [];
  let anyUpdated = false;

  for (const commit of commits.slice(0, MAX_COMMITS_PER_PUSH)) {
    const message = String(commit.message || '');
    const commitCodesInMessage = extractCommitCodes(message);

    let analysis = filterCommitMessage(message);
    if (!analysis.found && commitCodesInMessage.length === 0) {
      analysis = await analyzeCommit(message); // slow path, only when needed
    }

    let task = null;
    let displayId = analysis.id || null;

    if (analysis.found && analysis.id) {
      displayId = analysis.id;
      task = await ProjectTask.findOne({ stepId: { $in: stepIds }, displayId }).lean();
      if (!task) {
        task = await ProjectTask.findOne({
          stepId: { $in: stepIds },
          displayId: { $regex: `^${escapeRegExp(String(displayId))}$`, $options: 'i' },
        }).lean();
      }
    }

    if (!task && commitCodesInMessage.length > 0) {
      task = await ProjectTask.findOne({
        stepId: { $in: stepIds },
        commitCode: { $in: commitCodesInMessage },
      }).lean();
    }

    if (!task) {
      results.push({ commit: commit.id, status: 'no_task_found' });
      continue;
    }

    const fromStatus = task.status;
    const hasOwnerGeneratedCommitCode = Boolean(
      task.commitCode && commitCodesInMessage.includes(String(task.commitCode))
    );

    const updateData = {
      commitMessage: message,
      commitUrl: commit.url,
      commitAuthor: sender?.login || commit.author?.name || 'Unknown',
      commitTimestamp: commit.timestamp || new Date().toISOString(),
    };

    const nextStatus = computeStatusFromCommit({ fromStatus, hasOwnerGeneratedCommitCode });
    if (nextStatus) updateData.status = nextStatus;

    await ProjectTask.updateOne({ _id: task._id }, { $set: updateData });
    require('../services/googleCalendar').syncTask(task._id);
    anyUpdated = true;

    if (updateData.status && updateData.status !== fromStatus) {
      await logTaskProgressActivity({
        recipients: [project.ownerUid, ...(project.team || []), task.assignedTo],
        taskTitle: task.title,
        projectName: project.name,
        actorName: sender?.login || commit.author?.name || 'GitHub',
        projectId: project._id,
        taskId: task._id,
        fromStatus,
        toStatus: updateData.status,
      });
    }

    if (io) {
      emitToProjectMembers(io, project, 'taskUpdated', {
        task: normalizeDoc({ ...task, ...updateData }),
        taskId: String(task._id),
        status: updateData.status || task.status,
        projectId: String(project._id),
      });
    }

    results.push({
      commit: commit.id,
      displayId: task.displayId || displayId || null,
      status: 'updated',
      action: hasOwnerGeneratedCommitCode ? 'Complete' : 'In Progress',
    });
  }

  // One project snapshot per push (was one per commit).
  if (anyUpdated && io) {
    const projectData = await getProjectWithSteps(project._id);
    emitToProjectMembers(io, projectData, 'projectUpdate', {
      projectId: projectData.id,
      project: projectData,
    });
  }

  return results;
}

router.post('/github', verifyGithub, async (req, res) => {
  try {
    const event = req.headers['x-github-event'];
    if (event !== 'push') {
      return res.status(200).json({ message: `Ignoring event: ${event}` });
    }

    const { commits, repository, sender } = req.body || {};
    if (!Array.isArray(commits) || commits.length === 0) {
      return res.status(200).json({ message: 'No commits to process' });
    }

    const deliveryId = req.get('x-github-delivery');
    if (deliveryId && !markDeliveryIfNew(deliveryId)) {
      return res.status(200).json({ message: 'Duplicate delivery ignored' });
    }

    // Acknowledge immediately: GitHub gives up after ~10s and retries, and the
    // work below (DB queries, optional LLM call) can take longer than that.
    res.status(202).json({ message: 'Webhook accepted', commits: commits.length });

    const io = req.app.get('io');
    setImmediate(() => {
      processPushCommits({ commits, repository, sender, io }).catch((error) => {
        console.error('Webhook processing error:', error);
        // Allow GitHub's redelivery to be processed after a failure.
        if (deliveryId) seenDeliveries.delete(deliveryId);
      });
    });
  } catch (error) {
    console.error('Webhook processing error:', error);
    sendInternalError(res, error, 'Webhook processing failed');
  }
});

// Exported for tests.
router.__processPushCommits = processPushCommits;
router.__resetDeliveries = () => seenDeliveries.clear();

module.exports = router;
