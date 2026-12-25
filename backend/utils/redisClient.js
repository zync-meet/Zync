/**
 * @fileoverview redisClient.js
 * @module redisClient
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
const { createClient } = require('redis'); // WHAT: Import createClient from redis package. WHY: To establish a connection to Redis server.

let client = null; // WHAT: Declare singleton client variable. WHY: To hold the single Redis connection instance.
let ready = false; // WHAT: Declare ready flag. WHY: To track whether the connection is active and ready for commands.

/** A new connection with this server's settings. Most code wants the shared one below. */
function createRedisClient({ reconnectStrategy, ...options } = {}) {
  const url = process.env.REDIS_URL || 'redis://localhost:6379';
  const on = (value) => ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
  const useTls = process.env.REDIS_TLS?.trim() ? on(process.env.REDIS_TLS) : url.startsWith('rediss://');
  return createClient({
    url: useTls ? url.replace(/^redis:\/\//i, 'rediss://') : url.replace(/^rediss:\/\//i, 'redis://'),
    RESP: 2, // Every Redis provider speaks this older protocol; the newer one brings Zync nothing.
    ...options,
    socket: {
      connectTimeout: 5000,
      socketTimeout: 0,
      keepAlive: true,
      keepAliveInitialDelay: 10000,
      tls: useTls,
      // Off only on purpose, for a Redis whose certificate nobody signed.
      rejectUnauthorized: useTls ? on(process.env.REDIS_TLS_REJECT_UNAUTHORIZED?.trim() || 'true') : undefined,
      reconnectStrategy,
    },
  });
}

/** Never gives up on a Redis that is set up: it is used again as soon as it is back. */
const keepTrying = (retries) => {
  if (!process.env.REDIS_URL && retries > 3) return new Error('There is no Redis on this computer');
  const delay = Math.min(1000 * 2 ** retries, 60000);
  console.warn(`[Redis] Reconnecting in ${delay / 1000}s (attempt ${retries + 1})`);
  return delay;
};

/** The shared connection of this server. */
function getRedisClient() {
  if (!client) {
    client = createRedisClient({ reconnectStrategy: keepTrying });

    client.on('ready', () => { // WHAT: Listen for ready event. WHY: Track successful connection state.
      ready = true; // WHAT: Update flag. WHY: Mark client as usable.
      console.log('[Redis] Client ready'); // WHAT: Log success. WHY: Info logging.
    });

    client.on('error', (err) => { // WHAT: Listen for error events. WHY: Handle connection failures.
      ready = false; // WHAT: Mark not ready. WHY: Prevent use of broken connection.
      const untrusted = /certificate|CERT_/i.test(`${err.message} ${err.code}`);
      console.error('[Redis] Client error:', err.message, untrusted ? '(only if you trust this Redis anyway: REDIS_TLS_REJECT_UNAUTHORIZED=false)' : '');
    });

    client.on('end', () => { // WHAT: Listen for end event. WHY: Detect closed connections.
      ready = false; // WHAT: Update flag. WHY: Mark client as unusable.
      console.warn('[Redis] Connection closed'); // WHAT: Log closure. WHY: Visibility.
    });
  }

  return client; // WHAT: Return the singleton instance. WHY: Provide access to caller.
}

function isAvailable() { // WHAT: Define helper to check availability. WHY: Allow safe checks before using cache.
  return ready && client !== null && client.isReady; // WHAT: Combine checks. WHY: Ensure client exists and is fully ready.
}

async function connectRedis() { // WHAT: Define async connection starter. WHY: App startup hook.
  try { // WHAT: Use try block. WHY: Catch connection errors gracefully.
    const c = getRedisClient(); // WHAT: Get or init client. WHY: Prepare instance.
    await c.connect(); // WHAT: Await connection. WHY: Ensure it connects before proceeding.
    console.log('[Redis] Connected successfully'); // WHAT: Log success. WHY: Info logging.
  } catch (err) { // WHAT: Catch block. WHY: Handle failures without crashing the app.
    console.warn(`[Redis] Connection failed — server continues without cache: ${err.message}`); // WHAT: Log warning. WHY: App is resilient and can run without redis.
  }
}

async function disconnectRedis() { // WHAT: Define disconnection logic. WHY: Clean shutdown on app exit.
  if (client) { // WHAT: Check if client exists. WHY: Avoid errors if never connected.
    try { // WHAT: Use try block. WHY: Catch quit errors.
      await client.quit(); // WHAT: Gracefully close connection. WHY: Ensure commands finish.
    } catch { // WHAT: Catch error silently. WHY: Disconnect failures aren't critical during shutdown.

    }
    client = null; // WHAT: Clear reference. WHY: Prevent memory leaks.
    ready = false; // WHAT: Reset flag. WHY: Reflect disconnected state.
  }
}

module.exports = { createRedisClient, getRedisClient, isAvailable, connectRedis, disconnectRedis }; // WHAT: Export methods. WHY: Make Redis functions available across app.
