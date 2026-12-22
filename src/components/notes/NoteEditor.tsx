/**
 * @fileoverview NoteEditor.tsx
 * @module NoteEditor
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
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';

import { useCreateBlockNote } from '@blocknote/react';
import { BlockNoteView } from '@blocknote/mantine';
import '@blocknote/mantine/style.css';
import { updateNote, Note } from '../../services/notesService';
import { fetchProjects, createQuickTask, Project, TaskSearchResult } from '../../api/projects';
import { cn } from '@/lib/utils';

import { useNotePresence } from '@/hooks/useNotePresence';
import FixedToolbar from './FixedToolbar';
import { toast } from 'sonner';
import { EditorHeader } from './editor/EditorHeader';
import { TaskDialogs } from './editor/TaskDialogs';
import { ShareDialog } from './editor/ShareDialog';

import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import { Awareness } from 'y-protocols/awareness';
import { SocketIOProvider } from '../../lib/SocketIOProvider';
import { NOTE_FRAGMENT, blocksToUpdate, createSeed, isBlank, localCopyLoaded, toBlocks } from '../../lib/noteSeed';

interface NoteEditorProps {
  note: Note;
  user: { uid: string; displayName?: string; email?: string; photoURL?: string };
  onUpdate: (note: Note) => void;
  className?: string;
}

const COLLABORATOR_COLORS = [
  '#ef4444',
  '#f97316',
  '#eab308',
  '#22c55e',
  '#14b8a6',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
  '#06b6d4',
  '#a855f7',
];

export const getColorForUser = (userId: string): string => {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) {
    hash = userId.charCodeAt(i) + ((hash << 5) - hash);
  }
  return COLLABORATOR_COLORS[Math.abs(hash) % COLLABORATOR_COLORS.length];
};




const NoteEditorInner: React.FC<
  NoteEditorProps & {
    doc: Y.Doc;
    provider: { awareness: Awareness };
    isEditable: boolean;
    notice?: string;
  }
> = ({ note, user, onUpdate, className, doc, provider, isEditable, notice }) => {
  const [title, setTitle] = useState(note.title || '');
  const titleTimerRef = useRef<NodeJS.Timeout | null>(null);
  const [status, setStatus] = useState<'Saved' | 'Saving...'>('Saved');

  const [projects, setProjects] = useState<Project[]>([]);
  const [taskDialogOpen, setTaskDialogOpen] = useState(false);
  const [taskLinkDialogOpen, setTaskLinkDialogOpen] = useState(false);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [selectedTaskText, setSelectedTaskText] = useState('');

  const { activeUsers, updateCursorPosition, remoteCursors } = useNotePresence(note.id, user);

  useEffect(() => {
    const handleOpenLinkTask = () => setTaskLinkDialogOpen(true);
    const handleOpenShare = () => setShareDialogOpen(true);

    window.addEventListener('open-link-task-dialog', handleOpenLinkTask);
    window.addEventListener('open-share-note-dialog', handleOpenShare);

    return () => {
      window.removeEventListener('open-link-task-dialog', handleOpenLinkTask);
      window.removeEventListener('open-share-note-dialog', handleOpenShare);
    };
  }, []);

  useEffect(() => {
    setTitle(note.title || '');
  }, [note.title]);

  useEffect(() => {
    if (user.uid) {
      fetchProjects()
        .then(setProjects)
        .catch((e) => console.error(e));
    }
  }, [user.uid]);

  /** Title typed but not saved yet, so leaving the note right away does not lose it. */
  const pendingTitleRef = useRef<string | null>(null);

  const handleTitleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!isEditable) {
      return;
    }
    const newTitle = e.target.value;
    setTitle(newTitle);
    setStatus('Saving...');
    pendingTitleRef.current = newTitle;

    if (titleTimerRef.current) {
      clearTimeout(titleTimerRef.current);
    }

    titleTimerRef.current = setTimeout(async () => {
      pendingTitleRef.current = null;
      try {
        await updateNote(note.id, { title: newTitle });
        setStatus('Saved');
        onUpdate({ ...note, title: newTitle });
      } catch (error) {
        console.error('Failed to save title', error);
        toast.error('Failed to save the title');
      }
    }, 1000);
  };

  useEffect(() => {
    return () => {
      if (titleTimerRef.current) {
        clearTimeout(titleTimerRef.current);
      }
      if (pendingTitleRef.current !== null) {
        updateNote(note.id, { title: pendingTitleRef.current }).catch((e) =>
          console.error('Failed to save title', e)
        );
        pendingTitleRef.current = null;
      }
    };
  }, [note.id]);

  const editorOptions = useMemo(
    () => ({
      collaboration: {
        provider,
        fragment: doc.getXmlFragment(NOTE_FRAGMENT),
        user: {
          name: user.displayName || 'Anonymous',
          color: getColorForUser(user.uid),
        },
      },
    }),
    [provider, doc, user.uid, user.displayName]
  );

  const editor = useCreateBlockNote(editorOptions);



  // The document itself is synced by the provider. This keeps the JSON copy used
  // by lists and the API up to date, and only after this user's own edits: a
  // device that merely opened the note must never write.
  useEffect(() => {
    if (!editor || !isEditable) {
      return;
    }
    let timer: ReturnType<typeof setTimeout> | null = null;

    const save = () => updateNote(note.id, { content: editor.document, fromLiveDoc: true });

    const handleDocUpdate = (
      _update: Uint8Array,
      _origin: unknown,
      _doc: Y.Doc,
      transaction: Y.Transaction
    ) => {
      if (!transaction.local) {
        return;
      }
      setStatus('Saving...');
      if (timer) {
        clearTimeout(timer);
      }
      timer = setTimeout(async () => {
        timer = null;
        try {
          await save();
          setStatus('Saved');
        } catch (error) {
          toast.error('Failed to save changes');
        }
      }, 2000);
    };

    doc.on('update', handleDocUpdate);
    return () => {
      doc.off('update', handleDocUpdate);
      if (timer) {
        clearTimeout(timer);
        save().catch((e) => console.error('Failed to save note copy', e));
      }
    };
  }, [doc, editor, isEditable, note.id]);

  const handleBlockFocus = useCallback(() => {
    try {
      if (editor) {
        const cursorPos = editor.getTextCursorPosition();
        if (cursorPos?.block?.id) {
          updateCursorPosition(cursorPos.block.id);
        }
      }
    } catch (e) {

    }
  }, [editor, updateCursorPosition]);

  useEffect(() => {
    if (!editor) {
      return;
    }


    const previousHighlights = document.querySelectorAll('[data-collab-user]');
    previousHighlights.forEach((el) => {
      el.removeAttribute('data-collab-user');
      el.removeAttribute('data-collab-color');
      el.removeAttribute('data-collab-name');
      (el as HTMLElement).style.removeProperty('--collab-color');
      (el as HTMLElement).style.removeProperty('border-left');
    });

    if (activeUsers.length === 0) {
      return;
    }


    let blockEls = document.querySelectorAll('.bn-block-outer[data-id]');
    if (blockEls.length === 0) {

      blockEls = document.querySelectorAll('[data-id]');
    }


    const processedIds = new Set<string>();

    blockEls.forEach((blockEl) => {
      const blockId = blockEl.getAttribute('data-id');
      if (!blockId || processedIds.has(blockId)) {
        return;
      }

      const activeCollaborator = remoteCursors[blockId];
      if (activeCollaborator) {
        processedIds.add(blockId);
        blockEl.setAttribute('data-collab-user', activeCollaborator.id);
        blockEl.setAttribute('data-collab-color', activeCollaborator.color);
        blockEl.setAttribute('data-collab-name', activeCollaborator.name || 'Someone');
        (blockEl as HTMLElement).style.setProperty('--collab-color', activeCollaborator.color);
        (blockEl as HTMLElement).style.borderLeft = `3px solid ${activeCollaborator.color}`;
        (blockEl as HTMLElement).style.position = 'relative';
      }
    });
  }, [editor, activeUsers, remoteCursors]);

  const openTaskCreation = () => {
    if (!editor) {
      return;
    }
    const selection = editor.getTextCursorPosition();
    const block = selection.block;
    let text = '';

    if (block && 'content' in block && Array.isArray(block.content)) {
      text = block.content.map((c: any) => c.text || '').join('');
    }

    if (!text) {
      toast.error('Please put cursor on a line with text');
      return;
    }

    setSelectedTaskText(text);
    setTaskDialogOpen(true);
  };

  const handleCreateTask = async (projectId: string) => {
    try {
      await createQuickTask(projectId, selectedTaskText);
      toast.success('Task created in project!');
      setTaskDialogOpen(false);
    } catch (e) {
      toast.error('Failed to create task');
    }
  };

  const handleInsertTaskLink = async (task: TaskSearchResult) => {
    if (!editor) {
      return;
    }

    let targetBlock;
    try {
      const pos = editor.getTextCursorPosition();
      targetBlock = pos ? pos.block : undefined;
    } catch (e) {

    }

    const blockToInsert = {
      type: 'paragraph' as const,
      content: [
        { type: 'text' as const, text: task.title + ' ', styles: { bold: true } },
        {
          type: 'link' as const,
          href: `/projects/${task.projectId}?task=${task.id}`,
          content: [{ type: 'text' as const, text: '🔗', styles: {} }],
        },
      ],
    };

    if (targetBlock) {
      editor.insertBlocks([blockToInsert], targetBlock, 'after');
    } else {

      editor.insertBlocks([blockToInsert], editor.document[editor.document.length - 1], 'after');
    }
    setTaskLinkDialogOpen(false);
  };

  if (!editor) {
    return (
      <div className="h-full w-full flex items-center justify-center text-sm text-muted-foreground">
        Loading editor…
      </div>
    );
  }

  return (
    <div className={cn('flex flex-col h-full', className)}>
      {notice && (
        <div role="status" className="px-4 py-2 text-xs text-center bg-amber-500/10 text-amber-700 dark:text-amber-300 border-b border-border/10">
          {notice}
        </div>
      )}
      {isEditable && (
        <FixedToolbar
          editor={editor}
          onLinkTask={() => setTaskLinkDialogOpen(true)}
          onAddTask={openTaskCreation}
        />
      )}

      <div className="flex-1 overflow-y-auto bg-transparent scrollbar-thin">
        <div className="max-w-4xl mx-auto min-h-screen bg-secondary/5 border-x border-border/10 backdrop-blur-md shadow-none">
          <div className="px-5 py-6 md:px-16 md:py-12">
            <EditorHeader
              note={note}
              user={user}
              title={title}
              status={status}
              isEditable={isEditable}
              activeUsers={activeUsers}
              onTitleChange={handleTitleChange}
            />

            <div
              className="prose dark:prose-invert prose-neutral max-w-none prose-headings:text-foreground prose-p:text-muted-foreground prose-a:text-foreground prose-lg ZYNC-editor-overrides"
              onClick={handleBlockFocus}
              onKeyUp={handleBlockFocus}
            >
              <BlockNoteView
                editor={editor}
                editable={isEditable}
                slashMenu={isEditable}
                onSelectionChange={handleBlockFocus}
                theme="dark"
                className="ZYNC-editor-overrides"
              />
            </div>
          </div>
        </div>
      </div>

      <TaskDialogs
        user={user}
        projects={projects}
        taskDialogOpen={taskDialogOpen}
        setTaskDialogOpen={setTaskDialogOpen}
        taskLinkDialogOpen={taskLinkDialogOpen}
        setTaskLinkDialogOpen={setTaskLinkDialogOpen}
        selectedTaskText={selectedTaskText}
        onCreateTask={(pid) => handleCreateTask(pid)}
        onLinkTask={handleInsertTaskLink}
      />

      <ShareDialog
        noteId={note.id}
        isOpen={shareDialogOpen}
        onOpenChange={setShareDialogOpen}
        // The owner is implicit server-side; surface them in the dialog list.
        currentPermissions={{
          ...(note.permissions || {}),
          ...(note.ownerId ? { [note.ownerId]: 'owner' as const } : {}),
        }}
      />
    </div>
  );
};




const CONNECT_GRACE_MS = 5000;

interface NoteView {
  doc: Y.Doc;
  provider: { awareness: Awareness };
  isEditable: boolean;
  notice?: string;
}

const NoteEditor: React.FC<NoteEditorProps> = (props) => {
  const { note, user } = props;
  const [view, setView] = useState<NoteView | null>(null);
  const [isDenied, setIsDenied] = useState(false);

  // Read when needed, without restarting the session every time the list refreshes.
  const noteRef = useRef(note);
  noteRef.current = note;

  useEffect(() => {
    const ydoc = new Y.Doc();
    // "v2": documents that started from the server's copy. Copies made by older
    // versions have an unrelated history and would duplicate the text if merged.
    const localCopy = new IndexeddbPersistence(`zync-note-v2-${note.id}`, ydoc);
    let provider: SocketIOProvider | null = null;
    let previewDoc: Y.Doc | null = null;
    let graceTimer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    setView(null);
    setIsDenied(false);

    /** Read-only view of saved content, in a throwaway document. */
    const showPreview = (content: unknown, notice?: string) => {
      previewDoc?.destroy();
      previewDoc = new Y.Doc();
      Y.applyUpdate(previewDoc, blocksToUpdate(toBlocks(content)));
      setView({
        doc: previewDoc,
        provider: { awareness: new Awareness(previewDoc) },
        isEditable: false,
        notice,
      });
    };

    const start = async () => {
      await localCopyLoaded(localCopy);
      if (cancelled) {
        return;
      }

      const live = new SocketIOProvider(
        note.id,
        ydoc,
        {
          name: user.displayName || 'Anonymous',
          color: getColorForUser(user.uid),
          uid: user.uid,
        },
        {
          createSeed: (content) => createSeed(note.id, content),
          onSynced: (level) => {
            if (graceTimer) {
              clearTimeout(graceTimer);
            }
            setIsDenied(false);
            setView({ doc: ydoc, provider: live, isEditable: level !== 'viewer' });
          },
          onPreview: (content) => {
            if (graceTimer) {
              clearTimeout(graceTimer);
            }
            showPreview(content);
          },
          onDenied: () => {
            if (graceTimer) {
              clearTimeout(graceTimer);
            }
            setView(null);
            setIsDenied(true);
          },
          onError: (message) => toast.error(message),
        }
      );
      provider = live;

      graceTimer = setTimeout(() => {
        if (live.synced) {
          return;
        }
        const current = noteRef.current;
        if (ydoc.getXmlFragment(NOTE_FRAGMENT).length > 0) {
          const role = current.ownerId === user.uid ? 'owner' : current.permissions?.[user.uid];
          setView({
            doc: ydoc,
            provider: live,
            isEditable: role === 'owner' || role === 'editor',
            notice: "You're offline. Changes are kept on this device and sync when you reconnect.",
          });
        } else if (!isBlank(toBlocks(current.content))) {
          // Editing this copy could overwrite newer text, so it is read-only.
          showPreview(current.content, "Can't reach the server. Showing the last saved version, read-only.");
        }
      }, CONNECT_GRACE_MS);
    };

    start();

    return () => {
      cancelled = true;
      if (graceTimer) {
        clearTimeout(graceTimer);
      }
      provider?.destroy();
      localCopy.destroy();
      previewDoc?.destroy();
      ydoc.destroy();
    };
  }, [note.id, user.uid, user.displayName]);

  if (isDenied) {
    return (
      <div className="h-full w-full flex items-center justify-center text-sm text-muted-foreground">
        You no longer have access to this note.
      </div>
    );
  }

  if (!view) {
    return (
      <div className="h-full w-full flex items-center justify-center text-sm text-muted-foreground">
        Opening note…
      </div>
    );
  }

  return <NoteEditorInner key={view.doc.guid} {...props} {...view} />;
};

export default React.memo(NoteEditor, (prev, next) => {
  const isSameNote = prev.note.id === next.note.id;
  const isSameTitle = prev.note.title === next.note.title;
  const isSameUser = prev.user.uid === next.user.uid;
  return isSameNote && isSameTitle && isSameUser;
});
