/**
 * @fileoverview Project.js
 * @module Project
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

const projectSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    description: { type: String, default: '' },

    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    ownerUid: { type: String, required: true },

    team: { type: [String], default: [] },


    githubRepo: { type: String, default: null },
    githubRepoName: { type: String, default: null },
    githubRepoOwner: { type: String, default: null },
    /** The last task number handed out in this project. */
    taskCounter: { type: Number, default: 0 },
    // Set when GitHub stops returning the repo (deleted, or access lost).
    githubDisconnectedAt: { type: Date, default: null },
    githubIssueSync: { type: Boolean, default: false },
    // False when GitHub does not tell Zync about Issues, so only "Sync now" brings news
    githubIssueLive: { type: Boolean, default: true },
    githubIssuesSyncedAt: { type: Date, default: null },
    // Issues whose task was deleted in Zync: they must not come back
    githubIssuesIgnored: { type: [Number], default: [] },
    githubRepoIds: { type: [String], default: [] },


    architecture: { type: mongoose.Schema.Types.Mixed, default: null },
    architectureCacheKey: { type: String, default: null },
    architectureAnalyzedAt: { type: Date, default: null },


    meetLink: { type: String, default: null },


    isTrackingActive: { type: Boolean, default: false },


    lastWebhookEventAt: { type: Date, default: null },
    lastWebhookCommitCount: { type: Number, default: 0 },
    lastWebhookCommitShas: { type: [String], default: [] },
    lastWebhookChangedFiles: { type: [String], default: [] },
    lastWebhookPusher: { type: String, default: null },
    lastWebhookDeliveryId: { type: String, default: null },
    lastWebhookAiSummary: { type: String, default: null },
    lastWebhookAiTaskMentions: { type: Number, default: 0 },
    lastWebhookAiAnalyzedCommits: { type: Number, default: 0 },
  },
  {
    timestamps: true,
    collection: 'projects',
  }
);

projectSchema.index({ ownerId: 1 });
projectSchema.index({ ownerUid: 1 });
projectSchema.index({ team: 1 });
projectSchema.index({ githubRepoOwner: 1, githubRepoName: 1 }); // webhook hot path
projectSchema.index({ githubRepoIds: 1 }); // webhook hot path

module.exports = mongoose.model('Project', projectSchema);
