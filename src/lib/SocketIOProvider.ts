/**
 * @fileoverview SocketIOProvider.ts
 * @module SocketIOProvider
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
// Imports the entire Yjs library as 'Y' to handle Conflict-free Replicated Data Types (CRDTs) for real-time collaboration.
import * as Y from 'yjs';
import { Socket } from 'socket.io-client';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from 'y-protocols/awareness';
import { SOCKET_BASE_URL } from '@/lib/utils';
import { createAuthedSocket } from '@/lib/authed-socket';
import { Observable } from 'lib0/observable';

const ACK_TIMEOUT_MS = 10000;
const RETRY_DELAY_MS = 3000;
/** The server refuses larger updates. */
const MAX_UPDATE_BYTES = 4.5 * 1024 * 1024;

export type NoteAccess = 'owner' | 'editor' | 'viewer';

export interface NoteSyncHandlers {
  /** Build the first document from the saved content, for a note that has none yet. */
  createSeed: (content: unknown) => Promise<Uint8Array>;
  /** The document now contains everything the server has. */
  onSynced: (level: NoteAccess) => void;
  /** The note has no live document and this user may not create one. */
  onPreview: (content: unknown) => void;
  onDenied: () => void;
  /** An edit could not be sent; it is still stored in this browser. */
  onError: (message: string) => void;
}

interface Ack {
  ok: boolean;
  reason?: 'denied' | 'error';
  level?: NoteAccess;
  state?: ArrayBuffer | Uint8Array | null;
  content?: unknown;
}

const toBytes = (value: ArrayBuffer | Uint8Array): Uint8Array =>
  value instanceof Uint8Array ? value : new Uint8Array(value);

/**
 * Keeps a note's Y.Doc in sync with the server, which stores the document.
 *
 * On every (re)connect: load the server's document, merge it, send back what it
 * was missing. Nothing is sent before that, so an old or empty local copy can
 * never replace newer text.
 */
export class SocketIOProvider extends Observable<string> {
  doc: Y.Doc;
  socket: Socket;
  awareness: Awareness;
  synced = false;
  private level: NoteAccess | null = null;
  private destroyed = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private noteId: string,
    doc: Y.Doc,
    user: { uid: string; name?: string; color?: string },
    private handlers: NoteSyncHandlers
  ) {
    super();
    this.doc = doc;
    this.awareness = new Awareness(doc);
    this.awareness.setLocalStateField('user', {
      name: user.name || 'Anonymous',
      color: user.color || '#3b82f6',
    });

    this.socket = createAuthedSocket(`${SOCKET_BASE_URL}/notes`, {
      query: { userId: user.uid },
    });

    this.socket.on('connect', () => {
      this.emit('status', [{ status: 'connected' }]);
      this.sync();
    });

    this.socket.on('disconnect', () => {
      this.synced = false;
      this.emit('status', [{ status: 'disconnected' }]);
    });

    // Someone else created the first document while we were showing a preview.
    this.socket.on('yjs-ready', () => {
      if (!this.synced) { this.sync(); }
    });

    this.socket.on('yjs-update', ({ update }: { update: ArrayBuffer }) => {
      Y.applyUpdate(this.doc, toBytes(update), this);
    });

    this.socket.on('note-access-denied', () => this.deny());
    this.socket.on('note-access-changed', () => this.sync());

    this.socket.on('yjs-awareness', ({ update }: { update: ArrayBuffer }) => {
      applyAwarenessUpdate(this.awareness, toBytes(update), this);
    });

    this.doc.on('update', this.handleDocUpdate);
    this.awareness.on('update', this.handleAwarenessUpdate);
  }

  private get canEdit() {
    return this.level === 'owner' || this.level === 'editor';
  }

  private request(event: string, payload: object): Promise<Ack> {
    return this.socket
      .timeout(ACK_TIMEOUT_MS)
      .emitWithAck(event, { noteId: this.noteId, ...payload });
  }

  private async sync() {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    try {
      const joined = await this.request('yjs-join', {});
      if (this.destroyed) { return; }
      if (joined.reason === 'denied') { this.deny(); return; }
      if (!joined.ok || !joined.level) { throw new Error('Could not open the note'); }
      this.level = joined.level;

      let state = joined.state;
      if (!state) {
        if (!this.canEdit) {
          this.handlers.onPreview(joined.content);
          return;
        }
        const update = await this.handlers.createSeed(joined.content);
        const created = await this.request('yjs-init', { update });
        if (this.destroyed) { return; }
        if (!created.ok || !created.state) { throw new Error('Could not prepare the note'); }
        state = created.state;
      }

      const serverState = toBytes(state);
      Y.applyUpdate(this.doc, serverState, this);
      this.synced = true;
      // Edits made offline, or whose delivery was interrupted.
      const serverVector = Y.encodeStateVectorFromUpdate(serverState);
      this.send(Y.encodeStateAsUpdate(this.doc, serverVector));
      this.sendAwareness([this.awareness.clientID]);
      this.handlers.onSynced(joined.level);
    } catch (error) {
      if (this.destroyed || !this.socket.connected) { return; } // reconnecting syncs again
      console.error('[NoteSync] Sync failed, retrying', error);
      this.retryTimer = setTimeout(() => this.sync(), RETRY_DELAY_MS);
    }
  }

  private deny() {
    if (this.destroyed) { return; }
    this.synced = false;
    this.level = null;
    this.handlers.onDenied();
  }

  private send(update: Uint8Array) {
    if (!this.synced || !this.canEdit) { return; }
    if (update.length > MAX_UPDATE_BYTES) {
      this.handlers.onError('This change is too large to sync');
      return;
    }
    this.request('yjs-update', { update })
      .then((ack) => {
        if (ack.ok || this.destroyed) { return; }
        if (ack.reason === 'denied') { this.level = 'viewer'; this.handlers.onSynced('viewer'); }
        else { this.handlers.onError('A change could not be saved'); }
      })
      .catch(() => {
        // No answer. Sync again: it compares documents and resends what is missing.
        if (!this.destroyed && this.socket.connected && this.synced) { this.sync(); }
      });
  }

  private sendAwareness(clients: number[]) {
    if (!this.synced) { return; }
    this.socket.emit('yjs-awareness', {
      noteId: this.noteId,
      update: encodeAwarenessUpdate(this.awareness, clients),
    });
  }

  private handleDocUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin !== this) { this.send(update); }
  };

  private handleAwarenessUpdate = (
    { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown
  ) => {
    if (origin !== this) { this.sendAwareness([...added, ...updated, ...removed]); }
  };

  destroy() {
    this.destroyed = true;
    if (this.retryTimer) { clearTimeout(this.retryTimer); }
    this.doc.off('update', this.handleDocUpdate);
    this.awareness.destroy();
    this.socket.disconnect();
    super.destroy();
  }
}
