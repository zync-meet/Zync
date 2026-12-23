/**
 * @fileoverview chatSocketHandler.js
 * @module chatSocketHandler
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
const Message = require('../models/Message');
const chatService = require('../services/chatService');
const { verifySocketHandshake } = require('./socketAuth');
const { RequestError } = require('../utils/requestError');

const isDbReady = () => mongoose.connection.readyState === 1;
const CATCHUP_BATCH = 200;
const CATCHUP_MAX_BATCHES = 10;
const CHAT_CHECK_MS = 60 * 1000;

/** Marks what arrived while this person was away as delivered, and tells the senders. */
const catchUpDeliveries = async (uid) => {
  for (let batch = 0; batch < CATCHUP_MAX_BATCHES; batch += 1) {
    const waiting = await Message.find({ receiverId: uid, delivered: false })
      .select('_id senderId')
      .sort({ _id: 1 })
      .limit(CATCHUP_BATCH)
      .lean();
    if (waiting.length === 0) return;

    await Message.updateMany(
      { _id: { $in: waiting.map((message) => message._id) } },
      { $set: { delivered: true, deliveredAt: new Date() } }
    );
    for (const senderId of new Set(waiting.map((message) => message.senderId))) {
      const messageIds = waiting.filter((message) => message.senderId === senderId).map((message) => String(message._id));
      chatService.emit([senderId], 'message-delivered', { messageIds });
    }
    if (waiting.length < CATCHUP_BATCH) return;
  }
};

/** Live updates for chats. Everything that is stored goes through chatService. */
module.exports = (io) => {
  const chatNamespace = io.of('/chat');
  chatService.attach(chatNamespace);

  chatNamespace.on('connection', async (socket) => {
    const uid = await verifySocketHandshake(socket);
    if (!uid) {
      console.warn(`[ChatSocket] Unauthenticated connection rejected (${socket.id})`);
      socket.disconnect();
      return;
    }
    socket.join(uid);

    // Chats this person was allowed to open a moment ago, so that typing does
    // not ask the database for every key.
    const opened = new Map();
    const open = async (chatId) => {
      const known = opened.get(chatId);
      if (known && known.until > Date.now()) return known.chat;
      const chat = await chatService.openChat(uid, chatId);
      if (opened.size > 50) opened.clear();
      opened.set(chatId, { chat, until: Date.now() + CHAT_CHECK_MS });
      return chat;
    };

    socket.on('typing', async (payload) => {
      const { chatId, isTyping, name } = payload || {};
      if (!isDbReady()) return;
      try {
        const chat = await open(chatId);
        chatService.emit(chat.members.filter((member) => member !== uid), 'user-typing', {
          chatId,
          userId: uid,
          name: typeof name === 'string' ? name.slice(0, 80) : '',
          isTyping: Boolean(isTyping),
        });
      } catch {
        // Not their chat: nothing to tell anyone.
      }
    });

    // The web app sends messages over HTTP. This stays for other clients.
    socket.on('send-message', async (payload) => {
      try {
        if (!isDbReady()) throw new RequestError(503, 'Database not available');
        await chatService.send(uid, payload?.chatId, payload || {});
      } catch (error) {
        if (!(error instanceof RequestError)) console.error('[ChatSocket] send-message error:', error);
        socket.emit('chat-error', { error: error instanceof RequestError ? error.message : 'Failed to send message' });
      }
    });

    if (isDbReady()) {
      catchUpDeliveries(uid).catch((error) => console.error('[ChatSocket] delivery catch-up error:', error.message));
    }
  });
};
