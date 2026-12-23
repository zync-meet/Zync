/**
 * @fileoverview NotesLayout.tsx
 * @module NotesLayout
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
import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Note,
  Folder,
  createFolder,
  createNote,
  duplicateNote,
  subscribeToFolders,
  subscribeToNotes,
  deleteNote,
  updateNote,
  deleteFolder,
} from '../../services/notesService';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragOverlay,
  defaultDropAnimationSideEffects,
  DragStartEvent,
  DragEndEvent,
  useDroppable,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
  AnimateLayoutChanges,
  defaultAnimateLayoutChanges,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { OpenNote } from './OpenNote';
import { ShareDialog, ShareDialogTarget } from './ShareDialog';
import { useNotePresence, ActiveUser } from '@/hooks/useNotePresence';
import { cn } from '@/lib/utils';
import {
  Search,
  Plus,
  FolderPlus,
  FileText,
  PencilRuler,
  ChevronRight,
  ChevronDown,
  Pin,
  Share2,
  Users,
  MoreHorizontal,
  Link as LinkIcon,
  FilePenLine,
  Trash,
  Edit,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { useConfirm } from '@/hooks/use-confirm';

interface NotesLayoutProps {
  user: { uid: string; displayName?: string; email?: string; photoURL?: string } | null;
  users?: any[];
  initialNoteId?: string | null;
  /** Called once after initialNoteId has been applied (so callers can clear it). */
  onInitialNoteConsumed?: () => void;
  className?: string;
  isPreview?: boolean;
  mockFolders?: Folder[];
  mockNotes?: Note[];
}

interface NoteListItemProps {
  note: Note;
  isSelected: boolean;
  ownerName?: string | null;
  onClick: () => void;
  onDelete: (id: string) => void;
  onRename: (note: Note) => void;
  onShare: (note: Note) => void;
  onTogglePin: (note: Note) => void;
}

const SortableNoteListItem = ({ note, ...props }: NoteListItemProps) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: note.id,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.3 : 1,
    zIndex: isDragging ? 100 : 1,
    position: 'relative' as const,
  };

  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners}>
      <NoteListItem note={note} {...props} />
    </div>
  );
};

const NoteListItem: React.FC<NoteListItemProps> = ({
  note,
  isSelected,
  ownerName,
  onClick,
  onDelete,
  onRename,
  onShare,
  onTogglePin,
}) => {
  // Notes made a moment ago have no access level yet: they are the person's own.
  const isOwner = !note.myAccess || note.myAccess === 'owner';
  const Icon = note.kind === 'canvas' ? PencilRuler : FileText;
  const formattedDate = useMemo(() => {
    if (!note.updatedAt && !note.createdAt) {
      return '';
    }
    const date = new Date(note.updatedAt || note.createdAt);
    if (isNaN(date.getTime())) {
      return '';
    }
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    if (diffMins < 1) {
      return 'Just now';
    }
    if (diffMins < 60) {
      return `${diffMins}m ago`;
    }
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) {
      return `${diffHours}h ago`;
    }
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }, [note.updatedAt, note.createdAt]);

  return (
    <div
      className={cn(
        'w-full flex items-center gap-1 px-3 py-2.5 rounded-md transition-colors duration-200 group relative',
        isSelected
          ? 'bg-sidebar-accent border-l-2 border-l-primary'
          : 'hover:bg-sidebar-accent/50 border-l-2 border-l-transparent'
      )}
    >
      <div onClick={onClick} className="flex-1 flex items-start gap-2 min-w-0 cursor-pointer">
        <Icon
          size={14}
          className={cn(
            'mt-0.5 shrink-0 transition-colors duration-200',
            isSelected ? 'text-foreground' : 'text-muted-foreground group-hover:text-foreground'
          )}
        />
        <div className="min-w-0 flex-1">
          <p
            className={cn(
              'text-sm font-medium truncate transition-colors duration-200',
              isSelected
                ? 'text-sidebar-foreground'
                : 'text-sidebar-foreground/80 group-hover:text-sidebar-foreground'
            )}
          >
            {note.title || 'Untitled'}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5 truncate">
            {ownerName ? `${ownerName}${formattedDate ? ` • ${formattedDate}` : ''}` : formattedDate}
          </p>
        </div>
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity focus:opacity-100"
          >
            <MoreHorizontal size={14} />
            <span className="sr-only">More options</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          {note.myAccess !== 'viewer' && (
          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation();
              onRename(note);
            }}
          >
            <Edit className="mr-2 h-4 w-4" />
            Rename
          </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation();
              onTogglePin(note);
            }}
          >
            <Pin className="mr-2 h-4 w-4" />
            {note.isPinned ? 'Unpin' : 'Pin to workspace'}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation();
              onShare(note);
            }}
          >
            <Share2 className="mr-2 h-4 w-4" />
            Share
          </DropdownMenuItem>
          {isOwner && (
            <>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className="text-red-600 focus:text-red-600"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(note.id);
            }}
          >
            <Trash className="mr-2 h-4 w-4" />
            Delete
          </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
};


const FolderListItem: React.FC<{
  folder: Folder;
  notes: Note[];
  selectedNoteId: string | null;
  isOwner: boolean;
  /** Whether this person may add notes to the folder. */
  canWrite: boolean;
  onTogglePin: (note: Note) => void;
  onSelectNote: (note: Note) => void;
  onCreateNote: () => void;
  onCreateCanvas: () => void;
  onShare: () => void;
  onDeleteFolder: (id: string) => void;
  onDeleteNote: (id: string) => void;
  onRenameNote: (note: Note) => void;
  onShareNote: (note: Note) => void;
}> = ({
  folder,
  notes,
  selectedNoteId,
  isOwner,
  canWrite,
  onTogglePin,
  onSelectNote,
  onCreateNote,
  onCreateCanvas,
  onShare,
  onDeleteFolder,
  onDeleteNote,
  onRenameNote,
  onShareNote,
}) => {
  const [isOpen, setIsOpen] = useState(true);
  const { setNodeRef, isOver } = useDroppable({
    id: folder.id,
    data: { type: 'folder', folder: folder },
  });

  return (
    <div className="mb-1" ref={setNodeRef}>
      <div
        className={cn(
          'flex items-center group rounded-md transition-colors duration-200',
          isOver && 'bg-sidebar-accent border-2 border-primary/50'
        )}
      >
        <button
          onClick={() => setIsOpen(!isOpen)}
          className="flex items-center gap-1.5 px-2 py-1.5 text-sm text-muted-foreground hover:text-sidebar-foreground transition-colors duration-200 flex-1 min-w-0"
        >
          {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <span className="truncate">{folder.name}</span>
          <span className="text-xs text-muted-foreground/60 ml-1">{notes.length}</span>
        </button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="p-1 rounded opacity-0 group-hover:opacity-100 hover:bg-sidebar-accent transition-all duration-200">
              <MoreHorizontal size={14} className="text-muted-foreground" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-40">
            {canWrite && <DropdownMenuItem onClick={onCreateNote}>
              <Plus size={14} className="mr-2" /> New Note
            </DropdownMenuItem>}
            {canWrite && <DropdownMenuItem onClick={onCreateCanvas}>
              <PencilRuler size={14} className="mr-2" /> New Canvas
            </DropdownMenuItem>}
            {!isOwner && (
              <DropdownMenuItem onClick={onShare}>
                <Users size={14} className="mr-2" /> People
              </DropdownMenuItem>
            )}
            {isOwner && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={onShare}>
                  <Share2 size={14} className="mr-2" /> Share
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-red-600 focus:text-red-600"
                  onClick={() => onDeleteFolder(folder.id)}
                >
                  <Trash size={14} className="mr-2" /> Delete Folder
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {isOpen && notes.length > 0 && (
        <SortableContext items={notes.map((n) => n.id)} strategy={verticalListSortingStrategy}>
          <div className="ml-4 space-y-0.5">
            {notes.map((note) => (
              <SortableNoteListItem
                key={note.id}
                note={note}
                isSelected={selectedNoteId === note.id}
                onClick={() => onSelectNote(note)}
                onDelete={onDeleteNote}
                onRename={onRenameNote}
                onShare={onShareNote}
                onTogglePin={onTogglePin}
              />
            ))}
          </div>
        </SortableContext>
      )}
    </div>
  );
};

export const NotesLayout: React.FC<NotesLayoutProps> = ({
  user,
  users = [],
  initialNoteId,
  onInitialNoteConsumed,
  className,
  isPreview,
  mockFolders,
  mockNotes,
}) => {
  const [folders, setFolders] = useState<Folder[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [selectedNote, setSelectedNote] = useState<Note | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const { confirm } = useConfirm();


  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const { setNodeRef: setUnorganizedRef, isOver: isUnorganizedOver } = useDroppable({
    id: 'unorganized-notes',
    data: { type: 'unorganized' },
  });

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;

    if (!over) {
      return;
    }

    const activeNoteId = active.id as string;
    const overId = over.id as string;


    const activeNote = notes.find((n) => n.id === activeNoteId);
    if (!activeNote) {
      return;
    }


    if (over.data.current?.type === 'folder') {
      const targetFolderId = overId;
      if (activeNote.folderId !== targetFolderId) {


        try {

          setNotes((prev) =>
            prev.map((n) => (n.id === activeNoteId ? { ...n, folderId: targetFolderId } : n))
          );
          await updateNote(activeNoteId, { folderId: targetFolderId });
          toast.success('Note moved');
        } catch (error) {
          toast.error('Failed to move note');
        }
      }
      return;
    }


    if (overId === 'unorganized-notes') {
      if (activeNote.folderId) {
        try {
          setNotes((prev) =>
            prev.map((n) => (n.id === activeNoteId ? { ...n, folderId: null } : n))
          );
          await updateNote(activeNoteId, { folderId: null });
          toast.success('Note moved to root');
        } catch (error) {
          toast.error('Failed to move note');
        }
      }
      return;
    }


    if (active.id !== over.id) {

      const overNote = notes.find((n) => n.id === overId);

      if (overNote && activeNote.folderId !== overNote.folderId) {

        try {
          setNotes((prev) =>
            prev.map((n) => (n.id === activeNoteId ? { ...n, folderId: overNote.folderId } : n))
          );
          await updateNote(activeNoteId, { folderId: overNote.folderId });

        } catch (error) {
          console.error(error);
        }
      } else {

        setNotes((items) => {
          const oldIndex = items.findIndex((item) => item.id === active.id);
          const newIndex = items.findIndex((item) => item.id === over.id);
          return arrayMove(items, oldIndex, newIndex);
        });
      }
    }
  };


  const [renameDialogOpen, setRenameDialogOpen] = useState(false);
  const [noteToRename, setNoteToRename] = useState<Note | null>(null);
  const [newNoteTitle, setNewNoteTitle] = useState('');


  const [editingTitle, setEditingTitle] = useState('');
  const titleDebounceRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (selectedNote) {
      setEditingTitle(selectedNote.title || '');
    }
  }, [selectedNote?.id, selectedNote?.title]);

  const handleTitleChangeTopBar = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newTitle = e.target.value;
    setEditingTitle(newTitle);

    if (titleDebounceRef.current) {
      clearTimeout(titleDebounceRef.current);
    }

    titleDebounceRef.current = setTimeout(async () => {
      if (!selectedNote) {
        return;
      }
      try {
        await updateNote(selectedNote.id, { title: newTitle });
        setSelectedNote((prev) => (prev ? { ...prev, title: newTitle } : null));
        setNotes((prev) =>
          prev.map((n) => (n.id === selectedNote.id ? { ...n, title: newTitle } : n))
        );
      } catch (error) {
        console.error('Failed to save title', error);
      }
    }, 1000);
  };


  const { activeUsers, isConnected } = useNotePresence(
    selectedNote?.id,
    user ? { uid: user.uid, displayName: user.displayName, photoURL: user.photoURL } : undefined
  );


  const [shareTarget, setShareTarget] = useState<ShareDialogTarget | null>(null);

  useEffect(() => {
    if (isPreview) {
      setFolders(mockFolders || []);
      return;
    }
    if (!user?.uid) {
      return;
    }
    const unsubscribeFolders = subscribeToFolders(user.uid, setFolders);
    return () => unsubscribeFolders();
  }, [user?.uid, isPreview, mockFolders]);

  useEffect(() => {
    if (isPreview) {
      setNotes(mockNotes || []);
      setIsLoading(false);
      return;
    }
    if (!user?.uid) {
      return;
    }
    const safeFolders = Array.isArray(folders) ? folders : [];
    const sharedFolderIds = safeFolders
      .filter(
        (f) =>
          f.ownerId !== user.uid &&
          Array.isArray(f.collaborators) &&
          f.collaborators.includes(user.uid)
      )
      .map((f) => f.id)
      .slice(0, 10);

    const unsubscribeNotes = subscribeToNotes(user.uid, sharedFolderIds, (fetchedNotes) => {
      setNotes(fetchedNotes);
      setIsLoading(false);
    });
    return () => unsubscribeNotes();
  }, [
    user?.uid,
    JSON.stringify(Array.isArray(folders) ? folders.map((f) => f.id) : []),
    isPreview,
    mockNotes,
  ]);


  useEffect(() => {
    if (selectedNote) {
      const updated = notes.find((n) => n.id === selectedNote.id);
      if (updated && updated !== selectedNote) {
        setSelectedNote(updated);
      }
    }
  }, [notes, selectedNote?.id]);


  useEffect(() => {
    if (initialNoteId && notes.length > 0) {
      const target = notes.find((n) => n.id === initialNoteId || n._id === initialNoteId);
      if (target && target.id !== selectedNote?.id) {
        setSelectedNote(target);
      }
      // Signal that the deep-link note was applied so the caller can clear
      // initialNoteId (prevents re-selecting it on later visits).
      onInitialNoteConsumed?.();
    }
  }, [initialNoteId, notes, onInitialNoteConsumed]);


  const filteredNotes = useMemo(() => {
    const safeNotes = Array.isArray(notes) ? notes : [];
    if (!searchQuery.trim()) {
      return safeNotes;
    }
    const q = searchQuery.toLowerCase();
    return safeNotes.filter(
      (n) =>
        n.title?.toLowerCase().includes(q) || JSON.stringify(n.content)?.toLowerCase().includes(q)
    );
  }, [notes, searchQuery]);

  const safeFolders = Array.isArray(folders) ? folders : [];
  const safeFilteredNotes = Array.isArray(filteredNotes) ? filteredNotes : [];
  const myFolders = safeFolders.filter((f) => f.ownerId === user?.uid);
  const sharedFolders = safeFolders.filter((f) => f.ownerId !== user?.uid);
  const myUnorganizedNotes = safeFilteredNotes.filter(
    (n) => !n.folderId && n.ownerId === user?.uid
  );
  const visibleFolderIds = useMemo(() => new Set(safeFolders.map((f) => f.id)), [safeFolders]);
  const sharedWithMeNotes = useMemo(() => {
    return safeFilteredNotes.filter(
      (n) => n.ownerId !== user?.uid && (!n.folderId || !visibleFolderIds.has(n.folderId))
    );
  }, [safeFilteredNotes, user?.uid, visibleFolderIds]);

  const getOwnerName = (note: Note): string | null => {
    if ((note as any).ownerName) {return (note as any).ownerName;}
    if ((note as any).owner?.displayName) {return (note as any).owner.displayName;}
    if (note.ownerId) {
      const found = users?.find(
        (u: any) => u.uid === note.ownerId || u._id === note.ownerId || u.id === note.ownerId
      );
      if (found?.displayName) {return found.displayName;}
      if (found?.email) {return found.email;}
    }
    return null;
  };


  const handleCreateNote = async (folderId?: string, kind: Note['kind'] = 'text') => {
    if (!user?.uid) {
      return;
    }
    try {
      const noteRef = await createNote({
        title: kind === 'canvas' ? 'Untitled canvas' : 'Untitled',
        kind,
        ownerId: user.uid,
        folderId: folderId || null,
      });
      const newNote: Note = {
        id: noteRef.id || noteRef._id,
        _id: noteRef.id || noteRef._id,
        title: noteRef.title,
        kind,
        content: [],
        ownerId: user.uid,
        folderId: folderId || null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      setSelectedNote(newNote);
      setNotes((prev) => [newNote, ...prev]);
    } catch (error) {
      toast.error('Failed to create note');
    }
  };

  const handleCreateFolder = async () => {
    if (!user?.uid) {
      return;
    }
    try {
      const folderRef = await createFolder({
        name: 'New Folder',
        ownerId: user.uid,
        type: 'personal',
      });
      const newFolder: Folder = {
        id: folderRef.id || folderRef._id,
        _id: folderRef.id || folderRef._id,
        name: 'New Folder',
        ownerId: user.uid,
        parentId: null,
        type: 'personal',
        color: '#3b82f6',
      };
      setFolders((prev) => [...prev, newFolder]);
      toast.success('Folder created');
    } catch (error) {
      toast.error('Failed to create folder');
    }
  };

  const handleDeleteFolder = async (id: string) => {
    const isConfirmed = await confirm({
      title: 'Delete Folder',
      description: 'Are you sure you want to delete this folder and all its contents?',
      checkboxLabel: 'I confirm I want to delete this folder'
    });
    if (!isConfirmed) {return;}

    try {
      await deleteFolder(id);
      toast.success('Folder deleted');
      if (selectedNote?.folderId === id) {
        setSelectedNote(null);
      }
      setFolders((prev) => prev.filter((f) => f.id !== id));
      setNotes((prev) => prev.filter((n) => n.folderId !== id));
    } catch (error) {
      console.error('Delete folder error:', error);
      toast.error('Failed to delete folder');
    }
  };

  const handleDeleteNote = async (id: string) => {
    const isConfirmed = await confirm({
      title: 'Delete Note',
      description: 'Are you sure you want to delete this note?',
      checkboxLabel: 'I confirm I want to delete this note'
    });
    if (!isConfirmed) {return;}

    try {
      await deleteNote(id);
      toast.success('Note deleted');
      if (selectedNote?.id === id) {
        setSelectedNote(null);
      }
      setNotes((prev) => prev.filter((n) => n.id !== id));
    } catch (error) {
      console.error('Delete error:', error);
      toast.error('Failed to delete note');
    }
  };

  const handleRenameStart = (note: Note) => {
    setNoteToRename(note);
    setNewNoteTitle(note.title);
    setRenameDialogOpen(true);
  };

  const handleRenameSubmit = async () => {
    if (!noteToRename) {
      return;
    }
    try {
      await updateNote(noteToRename.id, { title: newNoteTitle });
      toast.success('Note renamed');
      setNotes((prev) =>
        prev.map((n) => (n.id === noteToRename.id ? { ...n, title: newNoteTitle } : n))
      );
      if (selectedNote?.id === noteToRename.id) {
        setSelectedNote((prev) => (prev ? { ...prev, title: newNoteTitle } : null));
      }
      setRenameDialogOpen(false);
      setNoteToRename(null);
    } catch (error) {
      console.error(error);
      toast.error('Failed to rename note');
    }
  };

  const handleShareNote = (note: Note) =>
    setShareTarget({ kind: 'note', id: note.id, name: note.title || 'Untitled', canManage: note.ownerId === user?.uid });

  const handleDuplicateNote = async (note: Note) => {
    if (!user?.uid) {return;}
    try {
      const copy = await duplicateNote(note.id);
      const created: Note = { ...copy, myAccess: 'owner' };
      setNotes((prev) => [created, ...prev]);
      setSelectedNote(created);
      toast.success('Note duplicated');
    } catch (error) {
      toast.error('Failed to duplicate note');
    }
  };

  const handleMoveNote = async (note: Note, folderId: string | null) => {
    try {
      await updateNote(note.id, { folderId });
      setNotes((prev) => prev.map((n) => (n.id === note.id ? { ...n, folderId } : n)));
      setSelectedNote((prev) => (prev?.id === note.id ? { ...prev, folderId } : prev));
      toast.success('Note moved');
    } catch (error) {
      toast.error('Failed to move note');
    }
  };

  const handleTogglePin = async (note: Note) => {
    try {
      await updateNote(note.id, { isPinned: !note.isPinned });
      setNotes((prev) => prev.map((n) => (n.id === note.id ? { ...n, isPinned: !note.isPinned } : n)));
    } catch (error) {
      toast.error('Failed to pin note');
    }
  };

  const breadcrumb = useMemo(() => {
    if (!selectedNote) {
      return [];
    }
    const parts: string[] = [];
    if (selectedNote.folderId) {
      const folder = folders.find((f) => f.id === selectedNote.folderId);
      if (folder) {
        parts.push(folder.name);
      }
    } else if (user?.uid && selectedNote.ownerId !== user.uid) {
      parts.push('Shared with me');
    } else {
      parts.push('My Notes');
    }
    parts.push(selectedNote.title || 'Untitled');
    return parts;
  }, [selectedNote, folders, user?.uid]);

  if (isLoading) {
    return (
      <div className="h-full w-full flex items-center justify-center text-sm text-muted-foreground">
        Loading notes…
      </div>
    );
  }

  return (
    <div className={cn('flex h-full bg-transparent overflow-hidden', className)}>
      {/* ═══════════════════════════════════════════════════════════════════
          LEFT PANEL: Notes List (300px fixed)
      ═══════════════════════════════════════════════════════════════════ */}
      <div className="w-[300px] shrink-0 flex flex-col border-r border-sidebar-border bg-sidebar-background">
        {/* Sticky Header: Search + Actions */}
        <div className="sticky top-0 z-10 p-3 space-y-3 bg-sidebar-background border-b border-sidebar-border/50">
          {/* Search */}
          <div className="relative">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="text"
              placeholder="Search notes..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-sidebar-accent border border-sidebar-border rounded-md pl-9 pr-3 py-2 text-sm text-sidebar-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/50 focus:border-primary/50 transition-colors duration-200"
            />
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              className="flex-1 h-8 text-xs text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar-accent transition-colors duration-200"
              onClick={handleCreateFolder}
            >
              <FolderPlus size={14} className="mr-1.5" /> Folder
            </Button>
            <Button
              size="sm"
              className="flex-1 h-8 text-xs bg-foreground hover:bg-foreground/90 text-background transition-colors duration-200"
              onClick={() => handleCreateNote()}
            >
              <Plus size={14} className="mr-1.5" /> Note
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="flex-1 h-8 text-xs"
              onClick={() => handleCreateNote(undefined, 'canvas')}
            >
              <PencilRuler size={14} className="mr-1.5" /> Canvas
            </Button>
          </div>
        </div>

        {/* Scrollable List */}
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <div className="flex-1 overflow-y-auto p-2 space-y-4 scrollbar-thin">
            {/* Shared With Me */}
            {(sharedFolders.length > 0 || sharedWithMeNotes.length > 0) && (
              <div>
                <div className="px-2 py-1.5 text-[10px] font-semibold uppercase tracking-widest text-foreground flex items-center gap-1.5">
                  <Users size={10} /> Shared with me
                </div>
                {sharedFolders.map((folder) => (
                  <FolderListItem
                    key={folder.id}
                    folder={folder}
                    notes={filteredNotes.filter((n) => n.folderId === folder.id)}
                    selectedNoteId={selectedNote?.id || null}
                    isOwner={false}
                    onSelectNote={setSelectedNote}
                    onCreateNote={() => handleCreateNote(folder.id)}
                    onCreateCanvas={() => handleCreateNote(folder.id, 'canvas')}
                    canWrite={folder.collaboratorRoles?.[user?.uid || ''] === 'editor'}
                    onShare={() => setShareTarget({ kind: 'folder', id: folder.id, name: folder.name, canManage: false })}
                    onDeleteFolder={handleDeleteFolder}
                    onDeleteNote={handleDeleteNote}
                    onRenameNote={handleRenameStart}
                    onShareNote={handleShareNote}
                    onTogglePin={handleTogglePin}
                  />
                ))}
                <div className="space-y-0.5">
                  {sharedWithMeNotes.map((note) => (
                    <NoteListItem
                      key={note.id}
                      note={note}
                      ownerName={getOwnerName(note)}
                      isSelected={selectedNote?.id === note.id}
                      onClick={() => setSelectedNote(note)}
                      onDelete={handleDeleteNote}
                      onRename={handleRenameStart}
                      onShare={handleShareNote}
                      onTogglePin={handleTogglePin}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* My Folders */}
            {myFolders.length > 0 && (
              <div>
                <div className="px-2 py-1.5 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
                  Folders
                </div>
                {myFolders.map((folder) => (
                  <FolderListItem
                    key={folder.id}
                    folder={folder}
                    notes={filteredNotes.filter((n) => n.folderId === folder.id)}
                    selectedNoteId={selectedNote?.id || null}
                    isOwner={true}
                    onSelectNote={setSelectedNote}
                    onCreateNote={() => handleCreateNote(folder.id)}
                    onCreateCanvas={() => handleCreateNote(folder.id, 'canvas')}
                    canWrite
                    onShare={() => setShareTarget({ kind: 'folder', id: folder.id, name: folder.name, canManage: true })}
                    onDeleteFolder={handleDeleteFolder}
                    onDeleteNote={handleDeleteNote}
                    onRenameNote={handleRenameStart}
                    onShareNote={handleShareNote}
                    onTogglePin={handleTogglePin}
                  />
                ))}
              </div>
            )}

            {/* My Unorganized Notes */}
            <div
              ref={setUnorganizedRef}
              className={cn(
                'rounded-md transition-colors duration-200',
                isUnorganizedOver && 'bg-sidebar-accent/30 border-2 border-primary/20 border-dashed'
              )}
            >
              <div className="px-2 py-1.5 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
                Notes
              </div>
              <SortableContext
                items={myUnorganizedNotes.map((n) => n.id)}
                strategy={verticalListSortingStrategy}
              >
                <div className="space-y-0.5 min-h-[50px]">
                  {myUnorganizedNotes.map((note) => (
                    <SortableNoteListItem
                      key={note.id}
                      note={note}
                      isSelected={selectedNote?.id === note.id}
                      onClick={() => setSelectedNote(note)}
                      onDelete={handleDeleteNote}
                      onRename={handleRenameStart}
                      onShare={handleShareNote}
                      onTogglePin={handleTogglePin}
                    />
                  ))}
                  {myUnorganizedNotes.length === 0 && sharedWithMeNotes.length === 0 && !searchQuery && (
                    <p className="text-xs text-muted-foreground/60 px-3 py-2">No notes yet</p>
                  )}
                  {searchQuery && filteredNotes.length === 0 && (
                    <p className="text-xs text-muted-foreground/60 px-3 py-2">No results found</p>
                  )}
                </div>
              </SortableContext>
            </div>
          </div>
        </DndContext>
      </div>

      {/* ═══════════════════════════════════════════════════════════════════
          RIGHT PANEL: Editor Canvas (Flex-1)
      ═══════════════════════════════════════════════════════════════════ */}
      <div className="flex-1 flex flex-col min-w-0 bg-transparent">
        {selectedNote && user ? (
          <>
            {/* Slim Sticky Top Bar */}
            <div className="h-12 shrink-0 sticky top-0 z-10 flex items-center justify-between px-4 border-b border-border/10 backdrop-blur-md bg-secondary/10">
              {/* Breadcrumbs */}
              <div className="flex items-center gap-1.5 text-sm text-muted-foreground min-w-0 flex-1">
                {breadcrumb.map((part, i) => (
                  <React.Fragment key={i}>
                    {i > 0 && <ChevronRight size={12} className="text-border shrink-0" />}
                    {i === breadcrumb.length - 1 ? (
                      <input
                        value={editingTitle}
                        onChange={handleTitleChangeTopBar}
                        readOnly={selectedNote.myAccess === 'viewer'}
                        aria-label="Note title"
                        className="bg-transparent border-none outline-none text-foreground font-medium truncate min-w-[50px] w-full focus:ring-0"
                        placeholder="Untitled"
                      />
                    ) : (
                      <span className="truncate shrink-0">{part}</span>
                    )}
                  </React.Fragment>
                ))}
              </div>

              {/* Actions */}
              <div className="flex items-center gap-1">
                {/* User Facepile - Connected users */}
                {activeUsers.length > 0 && (
                  <div className="flex items-center mr-4">
                    {activeUsers.slice(0, 5).map((activeUser, index) => {

                      const initials = (activeUser.name || 'A')
                        .split(' ')
                        .map((part) => part.charAt(0).toUpperCase())
                        .slice(0, 2)
                        .join('');

                      return (
                        <div
                          key={activeUser.id}
                          className={cn(
                            'w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold text-foreground border-2 border-background',
                            index > 0 && '-ml-2'
                          )}
                          style={{ backgroundColor: activeUser.color, zIndex: 5 - index }}
                          title={activeUser.name || 'Anonymous'}
                        >
                          {activeUser.avatarUrl ? (
                            <img
                              src={activeUser.avatarUrl}
                              alt={activeUser.name || 'User'}
                              className="w-full h-full rounded-full object-cover"
                            />
                          ) : (
                            initials
                          )}
                        </div>
                      );
                    })}
                    {activeUsers.length > 5 && (
                      <div
                        className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold bg-secondary/50 text-foreground border-2 border-background -ml-2"
                        style={{ zIndex: 0 }}
                      >
                        +{activeUsers.length - 5}
                      </div>
                    )}
                  </div>
                )}
                {selectedNote.kind !== 'canvas' && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => window.dispatchEvent(new CustomEvent('open-link-task-dialog'))}
                  className="h-8 px-3 text-xs text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors duration-200"
                >
                  <LinkIcon size={14} className="mr-1.5" /> Link Task
                </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleShareNote(selectedNote)}
                  className="h-8 px-3 text-xs text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors duration-200"
                >
                  <Share2 size={14} className="mr-1.5" /> Share
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors duration-200"
                    >
                      <MoreHorizontal size={14} />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => handleDuplicateNote(selectedNote)}>Duplicate</DropdownMenuItem>
                    {selectedNote.ownerId === user.uid && (
                      <>
                        <DropdownMenuSub>
                          <DropdownMenuSubTrigger>Move to folder</DropdownMenuSubTrigger>
                          <DropdownMenuSubContent>
                            {selectedNote.folderId && (
                              <DropdownMenuItem onClick={() => handleMoveNote(selectedNote, null)}>No folder</DropdownMenuItem>
                            )}
                            {safeFolders
                              .filter((folder) => folder.id !== selectedNote.folderId)
                              .filter((folder) => folder.ownerId === user.uid || folder.collaboratorRoles?.[user.uid] === 'editor')
                              .map((folder) => (
                                <DropdownMenuItem key={folder.id} onClick={() => handleMoveNote(selectedNote, folder.id)}>
                                  {folder.name}
                                </DropdownMenuItem>
                              ))}
                            {safeFolders.length === 0 && <DropdownMenuItem disabled>No folders yet</DropdownMenuItem>}
                          </DropdownMenuSubContent>
                        </DropdownMenuSub>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-red-600 focus:text-red-600"
                          onClick={() => handleDeleteNote(selectedNote.id)}
                        >
                          <Trash size={14} className="mr-2" /> Delete
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>

            {/* Editor Canvas - Full height, NoteEditor handles paper styling */}
            <div className="flex-1 overflow-hidden bg-transparent">
              <OpenNote
                key={selectedNote.id}
                note={selectedNote}
                user={{
                  uid: user.uid,
                  displayName: user.displayName,
                  email: user.email,
                  photoURL: user.photoURL,
                }}
                onUpdate={(updated) => {
                  setSelectedNote(updated);
                  setNotes((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
                }}
                className="h-full"
              />
            </div>
          </>
        ) : (
          /* Empty State */
          <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground bg-transparent">
            <div className="mb-6 p-6 bg-foreground/[0.05] rounded-2xl border border-border backdrop-blur-md">
              <FilePenLine size={40} className="text-muted-foreground/50" />
            </div>
            <h3 className="text-lg font-medium text-foreground mb-2">No note selected</h3>
            <p className="text-sm text-muted-foreground text-center max-w-xs mb-6">
              Select a note from the sidebar or create a new one to start writing.
            </p>
            <Button
              onClick={() => handleCreateNote()}
              className="bg-foreground hover:bg-foreground/90 text-background transition-colors duration-200"
            >
              <Plus size={16} className="mr-2" /> Create Note
            </Button>
          </div>
        )}
      </div>

      {/* Rename Note Dialog */}
      <Dialog open={renameDialogOpen} onOpenChange={setRenameDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename Note</DialogTitle>
            <DialogDescription>Enter a new title for "{noteToRename?.title}".</DialogDescription>
          </DialogHeader>
          <div className="py-4 space-y-2">
            <Label htmlFor="note-title">Title</Label>
            <Input
              id="note-title"
              value={newNoteTitle}
              onChange={(e) => setNewNoteTitle(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleRenameSubmit()}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRenameDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleRenameSubmit} disabled={!newNoteTitle.trim()}>
              Rename
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ShareDialog target={shareTarget} users={users} onClose={() => setShareTarget(null)} />
    </div>
  );
};

export default NotesLayout;
