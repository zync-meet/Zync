/**
 * @fileoverview generateProjectRoutes.test.js
 * @module generateProjectRoutes.test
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
const request = require('supertest');

process.env.GROQ_API_KEY = 'dummy_key';

jest.mock('../middleware/authMiddleware', () => {
  return jest.fn((req, res, next) => {
    const authHeader = req.headers.authorization || req.headers.Authorization;
    if (authHeader === 'Bearer valid-token') {
      req.user = { uid: 'test-user-id', email: 'test@example.com' };
      return next();
    }
    return res.status(401).json({ message: 'No token provided' });
  });
});

const mockGroqCreate = jest.fn(() =>
  Promise.resolve({
    choices: [
      { message: { content: JSON.stringify({ architecture: {}, steps: [] }) } },
    ],
  })
);
const MockGroq = class {
  constructor() {
    this.chat = { completions: { create: mockGroqCreate } };
  }
};

jest.mock('groq-sdk', () => MockGroq);

jest.mock('axios', () => ({
  post: jest.fn(() => Promise.resolve({ data: { name: 'Test Project', owner: { login: 'test-user' } } })),
  // fetchRepoContext calls `contents` which returns an array; a bare object
  // caused "treeResponse.data.map is not a function" (500).
  get: jest.fn(() => Promise.resolve({ data: [] })),
  put: jest.fn(() => Promise.resolve({ data: { ok: true } })),
}));

jest.mock('../models/User', () => ({
  findOne: jest.fn(() => ({ lean: () => Promise.resolve({ _id: 'user_oid', uid: 'test-user-id', githubIntegration: { connected: true, accessToken: 'U2FsdGVkX1/X+G/ybPUZMYiPqt7h54wizf+UsnU3WUJyOR4pksAf1zDA1M5ylFnm' } }) })),
}));
jest.mock('../models/Project', () => ({
  create: jest.fn(() => Promise.resolve({ _id: 'project_oid' })),
  updateOne: jest.fn(() => Promise.resolve({ nModified: 1 })),
}));
jest.mock('../models/Step', () => ({
  insertMany: jest.fn((steps) => Promise.resolve(steps.map((s, idx) => ({ ...s, _id: `step_${idx}` })))),
}));
jest.mock('../models/ProjectTask', () => ({
  insertMany: jest.fn((tasks) => Promise.resolve(tasks.map((t, idx) => ({ ...t, _id: `task_${idx}` })))),
}));
jest.mock('../services/architectureService', () => ({ planFromIdea: jest.fn() }));
jest.mock('../utils/projectHelper', () => ({
  getProjectWithSteps: jest.fn(() => Promise.resolve({ id: 'new-project-id', name: 'Test Project' })),
}));

const { planFromIdea } = require('../services/architectureService');
const axios = require('axios');
const Project = require('../models/Project');
const generateProjectRoutes = require('../routes/generateProjectRoutes');

const app = express();
app.use(express.json());
app.use('/', generateProjectRoutes);

describe('Generate Project Routes', () => {
  it('should return 401 if not authenticated (no header)', async () => {
    const res = await request(app)
      .post('/')
      .send({ name: 'Test Project', description: 'Test Description' });

    expect(res.status).toBe(401);
    expect(res.body.message).toContain('No token provided');
  });

  const create = () =>
    request(app)
      .post('/')
      .set('Authorization', 'Bearer valid-token')
      .send({ name: 'Test Project', description: 'Test Description' });

  it('saves the plan and says it was made from the description', async () => {
    planFromIdea.mockResolvedValue({ highLevel: 'A plan', frontend: {}, backend: {}, database: {}, integrations: [] });
    const res = await create();
    expect(res.status).toBe(201);
    expect(res.body.warning).toBeUndefined();
    const saved = Project.updateOne.mock.calls[0][1].$set.architecture;
    expect(saved).toMatchObject({ highLevel: 'A plan', source: { kind: 'idea' } });
    expect(axios.put).toHaveBeenCalled();
  });

  it('never makes up a plan when the AI fails', async () => {
    jest.clearAllMocks();
    planFromIdea.mockRejectedValue(new Error('The AI did not answer.'));
    const res = await create();
    expect(res.status).toBe(201);
    expect(res.body.warning).toMatch(/without an architecture plan. The AI did not answer/);
    expect(Project.updateOne).not.toHaveBeenCalled();
    expect(axios.put).not.toHaveBeenCalled();
  });
});
