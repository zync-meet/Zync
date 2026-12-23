/**
 * @fileoverview ProjectTask.js
 * @module ProjectTask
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
const mongoose = require('mongoose');

const projectTaskSchema = new mongoose.Schema(
  {
    displayId: { type: String },
    title: { type: String, required: true },
    description: { type: String, default: null },
    status: { type: String, default: 'Ready' },

    /** Shown as TASK-<number>. Counts up per project, see services/taskService.js. */
    number: { type: Number },
    priority: { type: String, default: null },
    /** 'YYYY-MM-DD': a calendar day, so it does not shift between time zones. */
    dueDate: { type: String, default: null },
    labels: { type: [String], default: [] },
    /** Position within its board column. Tasks without one sort by creation time. */
    order: { type: Number },
    subtasks: {
      type: [{ title: { type: String, required: true }, done: { type: Boolean, default: false } }],
      default: [],
    },
    commentCount: { type: Number, default: 0 },

    assignedTo: { type: String, default: null },
    assignedUserIds: { type: [String], default: [] },
    assignedToName: { type: String, default: null },
    createdBy: { type: String, default: null },
    assignedBy: { type: String, default: null },


    commitCode: { type: String },
    commitMessage: { type: String, default: null },
    commitUrl: { type: String, default: null },
    commitAuthor: { type: String, default: null },
    commitTimestamp: { type: Date, default: null },


    repoIds: { type: [String], default: [] },

    githubBranchName: { type: String, default: null },
    completionCommitMessage: { type: String, default: null },
    githubPrUrl: { type: String, default: null },
    githubPrNumber: { type: Number, default: null },
    merged: { type: Boolean, default: false },
    // 'open', 'merged' or 'closed'. Empty on tasks linked before this was saved.
    githubPrState: { type: String, default: null },
    commits: {
      type: [
        {
          _id: false,
          sha: String,
          message: String,
          url: String,
          author: String,
          date: Date,
          // 'number' (TASK-12), 'branch' or 'ai'
          matchedBy: String,
        },
      ],
      default: [],
    },
    // "<project id>:<Issue number>". No default: the unique index would count empty values as equal.
    githubIssueKey: { type: String },
    githubIssueNumber: { type: Number },
    githubIssueUrl: { type: String },
    githubIssueUpdatedAt: { type: Date },
    // updated_at of the last change Zync itself made to the Issue
    githubIssuePushedAt: { type: Date },
    // Fields changed in Zync that GitHub does not have yet
    githubIssuePending: { type: [String], default: undefined },
    githubIssueError: { type: String },

    stepId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Step',
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'projecttasks',
  }
);

projectTaskSchema.index({ stepId: 1 });
projectTaskSchema.index({ title: 'text' });
projectTaskSchema.index({ assignedTo: 1 });
projectTaskSchema.index({ assignedUserIds: 1 });
projectTaskSchema.index({ status: 1 });
projectTaskSchema.index({ stepId: 1, dueDate: 1 });
projectTaskSchema.index({ githubBranchName: 1 }, { sparse: true }); // webhook branch lookups
projectTaskSchema.index({ displayId: 1 }, { unique: true, sparse: true });
projectTaskSchema.index({ githubIssueKey: 1 }, { unique: true, sparse: true });
projectTaskSchema.index({ commitCode: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model('ProjectTask', projectTaskSchema);
