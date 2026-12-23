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
import { getAuthHeaders } from '@/lib/auth-headers';
import { API_BASE_URL } from '@/lib/utils';
import { apiRequest } from '@/lib/api-request';
import { cachedRequest } from '@/lib/cached-request';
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



const LIST_REFRESH_MS = 30000;

/** Run now, every 30s while the tab is visible, and when the user comes back to it. */
const pollWhileVisible = (fetchNow: () => void) => {
    const refresh = () => {
        if (document.visibilityState === 'visible') {fetchNow();}
    };
    fetchNow();
    const interval = setInterval(refresh, LIST_REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
        clearInterval(interval);
        document.removeEventListener('visibilitychange', refresh);
    };
};

/**
 * Replaces Firestore onSnapshot subscription with a one-shot fetch + polling.
 * Returns an unsubscribe function to cancel the interval.
 */
export const subscribeToFolders = (userId: string, callback: (folders: Folder[]) => void) => {
    let cancelled = false;

    const fetchFolders = async () => {
        try {
            const items = await cachedRequest<any[]>('folders', '/api/notes/folders');
            if (!cancelled) {callback(items.map((item) => ({ ...item, id: item.id || item._id, _id: item.id || item._id })));}
        } catch (err) {
            console.error('[notesService] fetchFolders error:', err);
        }
    };

    const stopPolling = pollWhileVisible(fetchFolders);

    return () => {
        cancelled = true;
        stopPolling();
    };
};

export const subscribeToNotes = (userId: string, sharedFolderIds: string[], callback: (notes: Note[]) => void) => {
    let cancelled = false;

    const fetchNotes = async () => {
        try {
            const items = await cachedRequest<any[]>('notes', '/api/notes');
            if (!cancelled) {callback(items.map((item) => ({ ...item, id: item.id || item._id, _id: item.id || item._id })));}
        } catch (err) {
            console.error('[notesService] fetchNotes error:', err);
        }
    };

    const stopPolling = pollWhileVisible(fetchNotes);

    return () => {
        cancelled = true;
        stopPolling();
    };
};


export const createFolder = async (data: Partial<Omit<Folder, 'id' | '_id'>>) => {
    const h = await getAuthHeaders();
    const res = await fetch(`${API_BASE_URL}/api/notes/folders`, {
        method: 'POST',
        headers: h,
        body: JSON.stringify({
            parentId: null,
            type: 'personal',
            color: '#3b82f6',
            ...data
        })
    });
    if (!res.ok) {throw new Error('Failed to create folder');}
    return res.json();
};

export const createNote = async (data: Partial<Omit<Note, 'id' | '_id' | 'createdAt' | 'updatedAt'>>) => {
    const h = await getAuthHeaders();
    const res = await fetch(`${API_BASE_URL}/api/notes`, {
        method: 'POST',
        headers: h,
        body: JSON.stringify({
            folderId: null,
            content: [],
            ...data
        })
    });
    if (!res.ok) {throw new Error('Failed to create note');}
    return res.json();
};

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

export const deleteNote = async (id: string) => {
    const h = await getAuthHeaders();
    const res = await fetch(`${API_BASE_URL}/api/notes/${id}`, {
        method: 'DELETE',
        headers: h
    });
    if (!res.ok) {throw new Error('Failed to delete note');}
    return res.json();
};

export const updateFolder = async (id: string, data: Partial<Folder>) => {
    const h = await getAuthHeaders();
    const res = await fetch(`${API_BASE_URL}/api/notes/folders/${id}`, {
        method: 'PUT',
        headers: h,
        body: JSON.stringify(data)
    });
    if (!res.ok) {throw new Error('Failed to update folder');}
    return res.json();
};

export const deleteFolder = async (id: string) => {
    const h = await getAuthHeaders();
    const res = await fetch(`${API_BASE_URL}/api/notes/folders/${id}`, {
        method: 'DELETE',
        headers: h
    });
    if (!res.ok) {throw new Error('Failed to delete folder');}
    return res.json();
};

export const shareFolder = async (folderId: string, collaboratorIds: string[]) => {
    const h = await getAuthHeaders();
    const res = await fetch(`${API_BASE_URL}/api/notes/folders/${folderId}/share`, {
        method: 'POST',
        headers: h,
        body: JSON.stringify({ collaboratorIds })
    });
    if (!res.ok) {throw new Error('Failed to share folder');}
    return res.json();
};


export const getNote = async (id: string): Promise<Note | null> => {
    try {
        const h = await getAuthHeaders();
        const res = await fetch(`${API_BASE_URL}/api/notes/${id}`, { headers: h });
        if (!res.ok) {return null;}
        const data = await res.json();
        return { ...data, id: data.id || data._id, _id: data.id || data._id };
    } catch {
        return null;
    }
};

export const duplicateNote = async (id: string): Promise<Note> => {
    const copy = await apiRequest(`/api/notes/${id}/duplicate`, { method: 'POST' });
    return { ...copy, id: copy.id || copy._id };
};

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
