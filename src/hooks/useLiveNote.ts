import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { IndexeddbPersistence } from 'y-indexeddb';
import { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { localCopyLoaded } from '@/lib/local-copy';
import { SocketIOProvider } from '@/lib/SocketIOProvider';
import { getColorForUser } from '@/lib/user-color';
import type { Note } from '@/services/notesService';

/** What differs between a text note and a canvas. Must be a constant. */
export interface LiveNoteKind {
  /** The first version of the live document. */
  createSeed: (noteId: string, content: unknown) => Promise<Uint8Array>;
  hasContent: (doc: Y.Doc) => boolean;
  /** A read-only document made from the saved copy. */
  preview: (content: unknown) => Uint8Array;
  isBlank: (content: unknown) => boolean;
}

export interface LiveNoteView {
  doc: Y.Doc;
  provider: { awareness: Awareness };
  isEditable: boolean;
  notice?: string;
}

/** How long to wait for the server before the copy on this device is shown. */
const CONNECT_GRACE_MS = 5000;

/** Opens the live document of a note: kept on this device, and in sync with the server and other people. */
export const useLiveNote = (note: Note, user: { uid: string; displayName?: string }, kind: LiveNoteKind) => {
  const [view, setView] = useState<LiveNoteView | null>(null);
  const [isDenied, setIsDenied] = useState(false);
  const noteRef = useRef(note);
  noteRef.current = note;

  useEffect(() => {
    const ydoc = new Y.Doc();
    const localCopy = new IndexeddbPersistence(`zync-note-v2-${note.id}`, ydoc);
    let provider: SocketIOProvider | null = null;
    let previewDoc: Y.Doc | null = null;
    let graceTimer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    setView(null);
    setIsDenied(false);

    const showPreview = (content: unknown, notice?: string) => {
      previewDoc?.destroy();
      previewDoc = new Y.Doc();
      Y.applyUpdate(previewDoc, kind.preview(content));
      setView({ doc: previewDoc, provider: { awareness: new Awareness(previewDoc) }, isEditable: false, notice });
    };

    const start = async () => {
      // The local copy must be loaded before syncing, so offline edits are sent.
      await localCopyLoaded(localCopy);
      if (cancelled) {return;}
      const live = new SocketIOProvider(
        note.id,
        ydoc,
        { name: user.displayName || 'Anonymous', color: getColorForUser(user.uid), uid: user.uid },
        {
          createSeed: (content) => kind.createSeed(note.id, content),
          onSynced: (level) => {
            clearTimeout(graceTimer);
            setIsDenied(false);
            setView({ doc: ydoc, provider: live, isEditable: level !== 'viewer' });
          },
          onPreview: (content) => {
            clearTimeout(graceTimer);
            showPreview(content);
          },
          onDenied: () => {
            clearTimeout(graceTimer);
            setView(null);
            setIsDenied(true);
          },
          onError: (message) => toast.error(message),
        }
      );
      provider = live;

      graceTimer = setTimeout(() => {
        if (live.synced) {return;}
        const current = noteRef.current;
        if (kind.hasContent(ydoc)) {
          const role = current.ownerId === user.uid ? 'owner' : current.myAccess;
          setView({
            doc: ydoc,
            provider: live,
            isEditable: role === 'owner' || role === 'editor',
            notice: "You're offline. Changes are kept on this device and sync when you reconnect.",
          });
        } else {
          showPreview(
            current.content,
            kind.isBlank(current.content)
              ? "Can't reach the server, and this note is not on this device yet."
              : "Can't reach the server. Showing the last saved version, read-only."
          );
        }
      }, navigator.onLine ? CONNECT_GRACE_MS : 500);
    };
    start();

    return () => {
      cancelled = true;
      clearTimeout(graceTimer);
      provider?.destroy();
      localCopy.destroy();
      previewDoc?.destroy();
      ydoc.destroy();
    };
  }, [note.id, user.uid, user.displayName, kind]);

  return { view, isDenied };
};
