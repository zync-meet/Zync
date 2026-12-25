/**
 * @fileoverview notesService.ts
 * @module notesService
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
import { apiRequest } from '@/lib/api-request';
import { sendLater } from '@/lib/outbox';

export type ShareRole = 'viewer' | 'editor';

export interface SharePerson {
    uid: string;
    name: string;
    photoURL: string | null;
    role: ShareRole | 'owner';
}

export interface Folder {
    id: string;
    _id?: string;
    name: string;
    ownerId: string;
    parentId: string | null;
    type: 'personal' | 'team' | 'project';
    color: string;
    collaborators?: string[];
    collaboratorRoles?: Record<string, ShareRole>;
}

export interface Note {
    id: string;
    _id?: string;
    title: string;
    kind?: 'text' | 'canvas';
    content: any;
    ownerId: string;
    folderId: string | null;
    createdAt?: any;
    updatedAt: any;
    isPinned?: boolean;
    permissions?: Record<string, 'viewer' | 'editor' | 'owner'>;
    /** What the signed-in person may do with this note, directly or through its folder. */
    myAccess?: ShareRole | 'owner';
}



/** `fromLiveDoc`: the content is a copy of the live document; without it the server refuses to replace one. */
/** Also works without a connection: the newest value is kept on this device and sent later. */
export const updateNote = (id: string, data: Partial<Note> & { fromLiveDoc?: boolean }) =>
    sendLater({
        kind: 'note',
        scope: id,
        method: 'PUT',
        path: `/api/notes/${id}`,
        body: data,
        key: `note:${id}:${Object.keys(data).sort().join(',')}`,
        label: data.title || 'Note',
    });

type ShareTarget = { kind: 'note' | 'folder'; id: string };

const sharePath = ({ kind, id }: ShareTarget) => `/api/notes/${kind === 'folder' ? 'folders/' : ''}${id}`;

/** Everyone who can open this note or folder, the owner first. */
export const fetchSharePeople = (target: ShareTarget) => apiRequest<SharePerson[]>(`${sharePath(target)}/people`);

/** Gives somebody access, or changes the role they have. Notes also accept an email address. */
export const shareWith = (target: ShareTarget, who: { userId: string } | { email: string }, role: ShareRole) =>
    apiRequest(`${sharePath(target)}/share`, {
        method: 'POST',
        body: target.kind === 'folder' && 'userId' in who ? { collaboratorIds: [who.userId], role } : { ...who, role },
    });

export const removeShare = (target: ShareTarget, userId: string) =>
    apiRequest(`${sharePath(target)}/unshare`, { method: 'POST', body: { userId } });
