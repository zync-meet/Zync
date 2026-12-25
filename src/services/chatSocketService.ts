/**
 * @fileoverview chatSocketService.ts
 * @module chatSocketService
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
import type { Socket } from 'socket.io-client';
import { createAuthedSocket } from '@/lib/authed-socket';
import { addMessage, type ChatMessage } from '@/lib/chat';
import { flushOutbox, onSent } from '@/lib/outbox';
import { queryClient } from '@/lib/query-client';
import { SOCKET_BASE_URL } from '@/lib/utils';

export interface TypingEvent {
  chatId: string;
  userId: string;
  name: string;
  isTyping: boolean;
}

export const CHATS_KEY = ['chats'];
export const historyKey = (chatId: string) => ['chat', 'history', chatId];

let socket: Socket | null = null;
let users = 0;
let listTimer: ReturnType<typeof setTimeout> | undefined;
const typingListeners = new Set<(event: TypingEvent) => void>();
const messageListeners = new Set<(message: ChatMessage) => void>();

/** Many messages at once reload the list of chats only once. */
const refreshChats = () => {
  clearTimeout(listTimer);
  listTimer = setTimeout(() => queryClient.invalidateQueries({ queryKey: CHATS_KEY }), 250);
};
const changeHistory = (chatId: string, change: (messages: ChatMessage[]) => ChatMessage[]) =>
  queryClient.setQueryData<ChatMessage[]>(historyKey(chatId), (messages) => messages && change(messages));

const changeEverywhere = (ids: string[], fields: Partial<ChatMessage>) => {
  const wanted = new Set(ids);
  queryClient.setQueriesData<ChatMessage[]>({ queryKey: ['chat', 'history'] }, (messages) =>
    messages?.some((message) => wanted.has(message.id))
      ? messages.map((message) => (wanted.has(message.id) ? { ...message, ...fields } : message))
      : messages
  );
};

export const applyMessage = (message: ChatMessage) => {
  changeHistory(message.chatId, (messages) => addMessage(messages, message));
  refreshChats();
};
export const applyChange = (message: ChatMessage) => {
  // Quotes of a deleted message must not keep its text. The server does the same.
  const withoutQuote = (known: ChatMessage) =>
    message.deletedAt && known.replyTo?.id === message.id ? { ...known, replyTo: { ...known.replyTo, text: 'Deleted message' } } : known;
  changeHistory(message.chatId, (messages) => messages.map((known) => (known.id === message.id ? message : withoutQuote(known))));
  refreshChats();
};

onSent((item, result) => {
  if (item.kind === 'message') {applyMessage(result);}
});

/** Keeps chats up to date while at least one screen needs it. Returns a function that stops it. */
export const connectChat = () => {
  users += 1;
  if (!socket) {
    socket = createAuthedSocket(`${SOCKET_BASE_URL}/chat`);
    socket.on('connect', () => {
      // Whatever happened while there was no connection.
      queryClient.invalidateQueries({ queryKey: ['chat', 'history'] });
      refreshChats();
      flushOutbox();
    });
    socket.on('new-message', (message: ChatMessage) => {
      applyMessage(message);
      messageListeners.forEach((listener) => listener(message));
    });
    socket.on('message-changed', applyChange);
    socket.on('message-delivered', ({ messageIds }: { messageIds: string[] }) => changeEverywhere(messageIds, { delivered: true }));
    socket.on('message-seen', ({ messageIds }: { messageIds: string[] }) => changeEverywhere(messageIds, { delivered: true, seen: true }));
    socket.on('messages-cleared', ({ chatId }: { chatId: string }) => {
      changeHistory(chatId, () => []);
      refreshChats();
    });
    socket.on('chat-read', refreshChats);
    socket.on('chats-changed', refreshChats);
    socket.on('user-typing', (event: TypingEvent) => typingListeners.forEach((listener) => listener(event)));
  }
  return () => {
    users -= 1;
    if (users === 0) {
      socket?.disconnect();
      socket = null;
    }
  };
};

export const emitTyping = (chatId: string, isTyping: boolean, name: string) => {
  if (socket?.connected) {socket.emit('typing', { chatId, isTyping, name });}
};

const listenTo = <T>(listeners: Set<(value: T) => void>) => (listener: (value: T) => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export const onTyping = listenTo(typingListeners);
export const onMessage = listenTo(messageListeners);
