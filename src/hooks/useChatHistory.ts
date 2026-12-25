/**
 * @fileoverview useChatHistory.ts
 * @module useChatHistory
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
import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import { apiRequest } from '@/lib/api-request';
import { mergeHistory, type ChatMessage } from '@/lib/chat';
import { db } from '@/lib/db';
import { historyKey } from '@/services/chatSocketService';

const PAGE = 50;
const load = (chatId: string, limit: number, before?: string) =>
  apiRequest<ChatMessage[]>(`/api/chat/history/${chatId}?limit=${limit}${before ? `&before=${before}` : ''}`);

/** The messages of one chat, and a way to load older ones. */
export const useChatHistory = (chatId: string) => {
  const client = useQueryClient();
  const [complete, setComplete] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const query = useQuery<ChatMessage[]>({
    queryKey: historyKey(chatId),
    queryFn: async () => {
      const newest = await load(chatId, PAGE);
      if (newest.length < PAGE) {setComplete(true);}
      return mergeHistory(client.getQueryData<ChatMessage[]>(historyKey(chatId)) || [], newest);
    },
    staleTime: 30_000,
  });
  useEffect(() => setComplete(false), [chatId]);

  /** @returns the older messages that came in; none when the start of the chat is reached */
  const loadOlder = useCallback(
    async (limit = PAGE) => {
      const first = client.getQueryData<ChatMessage[]>(historyKey(chatId))?.[0];
      if (!first) {return [];}
      setLoadingOlder(true);
      try {
        const older = await load(chatId, limit, first.id);
        if (older.length < limit) {setComplete(true);}
        client.setQueryData<ChatMessage[]>(historyKey(chatId), (messages = []) =>
          messages[0]?.id === first.id ? [...older, ...messages] : messages
        );
        return older;
      } finally {
        setLoadingOlder(false);
      }
    },
    [chatId, client]
  );

  const messages = query.data || [];
  return {
    messages,
    error: messages.length ? null : (query.error as Error | null),
    isLoading: query.isLoading,
    retry: query.refetch,
    hasOlder: !complete && messages.length >= PAGE,
    loadingOlder,
    loadOlder,
  };
};

/** What was written here but did not reach the server yet. */
export const useWaitingMessages = (chatId: string, uid: string) =>
  useLiveQuery(
    async () => (await db.outbox.where({ uid, scope: chatId }).sortBy('id')).filter((item) => item.kind === 'message'),
    [chatId, uid],
    []
  );
