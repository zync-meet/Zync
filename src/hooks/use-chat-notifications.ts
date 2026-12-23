/**
 * @fileoverview use-chat-notifications.ts
 * @module use-chat-notifications
 *
 * ============================================================================
 * ZYNC ENTERPRISE ARCHITECTURE DOCUMENTATION
 * ============================================================================
 *
 * 1. ARCHITECTURAL CONTEXT
 * ----------------------------------------------------------------------------
 * This module is a critical component of the Zync platform's Client-Side Presentation & Logic Layer.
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
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { onAuthStateChanged } from 'firebase/auth';
import { toast } from 'sonner';
import { messagePreview } from '@/lib/chat';
import { auth } from '@/lib/firebase';
import { connectChat, onMessage } from '@/services/chatSocketService';

let chatOnScreen: string | null = null;

/** The chat the person is looking at gives no notifications. */
export const setChatOnScreen = (chatId: string | null) => {
  chatOnScreen = chatId;
  if (chatId) {toast.dismiss(`chat:${chatId}`);}
};

/**
 * Keeps the live connection for chats while somebody is signed in, and shows a
 * short message for every new chat message that is not on the screen.
 */
export const useChatNotifications = () => {
  const navigate = useNavigate();

  useEffect(() => {
    let uid: string | undefined;
    let disconnect: (() => void) | undefined;
    const stopAuth = onAuthStateChanged(auth, (user) => {
      if (user?.uid === uid) {return;}
      disconnect?.();
      uid = user?.uid;
      disconnect = uid ? connectChat() : undefined;
    });
    const stopMessages = onMessage((message) => {
      if (!uid || message.senderId === uid || (message.chatId === chatOnScreen && !document.hidden)) {return;}
      const text = messagePreview(message);
      toast(message.senderName || 'New message', {
        id: `chat:${message.chatId}`,
        description: text.length > 80 ? `${text.slice(0, 80)}…` : text,
        duration: 4000,
        action: { label: 'Open', onClick: () => navigate(`/dashboard/chat?chat=${encodeURIComponent(message.chatId)}`) },
      });
    });
    return () => {
      stopAuth();
      stopMessages();
      disconnect?.();
    };
  }, [navigate]);
};
