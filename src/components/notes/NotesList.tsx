import { type ReactNode, useState } from 'react';
import { DndContext, type DragEndEvent, PointerSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core';
import { formatDistanceToNow, isValid } from 'date-fns';
import { ChevronDown, ChevronRight, FileText, FolderPlus, MoreHorizontal, PencilRuler, Pin, Plus, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { Folder, Note } from '@/services/notesService';
import { isOwner, type NoteActions, NoteMenu } from './NoteMenu';

const NO_FOLDER = 'no-folder';

interface FolderActions {
  create: () => void;
  rename: (folder: Folder) => void;
  share: (folder: Folder) => void;
  remove: (folder: Folder) => void;
}

interface NotesListProps {
  uid?: string;
  notes: Note[];
  folders: Folder[];
  users: any[];
  selectedId: string | null;
  /** On a phone, dragging scrolls the list, and the menu moves a note. */
  phone?: boolean;
  onSelect: (note: Note) => void;
  onCreate: (kind: 'text' | 'canvas', folderId: string | null) => void;
  noteActions: NoteActions;
  folderActions: FolderActions;
}

const writable = (folder: Folder, uid?: string) => folder.ownerId === uid || folder.collaboratorRoles?.[uid || ''] === 'editor';

const ago = (note: Note) => {
  const date = new Date(note.updatedAt || note.createdAt);
  return isValid(date) ? formatDistanceToNow(date, { addSuffix: true }) : '';
};

const NoteRow = ({ note, owner, folders, selected, phone, onOpen, actions }: {
  note: Note; owner?: string; folders: Folder[]; selected: boolean; phone?: boolean; onOpen: () => void; actions: NoteActions;
}) => {
  const { listeners, setNodeRef, transform, isDragging } = useDraggable({ id: note.id, disabled: phone || !isOwner(note) });
  const Icon = note.kind === 'canvas' ? PencilRuler : FileText;
  return (
    <li
      ref={setNodeRef}
      style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : undefined}
      className={cn('flex items-center rounded-md', selected ? 'bg-sidebar-accent' : 'hover:bg-sidebar-accent/50', isDragging && 'relative z-50 opacity-70')}
    >
      <button type="button" aria-current={selected || undefined} onClick={onOpen} {...listeners} className="flex min-h-12 min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left">
        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{note.title || 'Untitled'}</span>
          <span className="block truncate text-xs text-muted-foreground">{[owner, ago(note)].filter(Boolean).join(' · ')}</span>
        </span>
        {note.isPinned && <Pin role="img" aria-label="Pinned" className="h-3 w-3 shrink-0 text-muted-foreground" />}
      </button>
      <NoteMenu note={note} folders={folders} actions={actions} className="h-9 w-9 shrink-0 text-muted-foreground" />
    </li>
  );
};

/** A part of the list that a note can be dropped on. */
const DropArea = ({ id, disabled, children }: { id: string; disabled?: boolean; children: ReactNode }) => {
  const { setNodeRef, isOver } = useDroppable({ id, disabled });
  return <div ref={setNodeRef} className={cn('rounded-md', isOver && 'bg-sidebar-accent/50 ring-1 ring-primary')}>{children}</div>;
};

const FolderRow = ({ folder, mine, canWrite, count, children, onCreate, actions }: {
  folder: Folder; mine: boolean; canWrite: boolean; count: number; children: ReactNode;
  onCreate: NotesListProps['onCreate']; actions: FolderActions;
}) => {
  const [open, setOpen] = useState(true);
  const Arrow = open ? ChevronDown : ChevronRight;
  return (
    <DropArea id={folder.id} disabled={!canWrite}>
      <div className="flex items-center">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-9 min-w-0 flex-1 items-center gap-1.5 px-2 text-left text-sm text-muted-foreground hover:text-foreground">
          <Arrow className="h-4 w-4 shrink-0" />
          <span className="truncate">{folder.name}</span>
          <span className="ml-1 text-xs">{count}</span>
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-muted-foreground" aria-label={`More for the folder ${folder.name}`}>
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {canWrite && (
              <>
                <DropdownMenuItem onSelect={() => onCreate('text', folder.id)}>New note</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onCreate('canvas', folder.id)}>New canvas</DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem onSelect={() => actions.share(folder)}>{mine ? 'Share' : 'People'}</DropdownMenuItem>
            {mine && (
              <>
                <DropdownMenuItem onSelect={() => actions.rename(folder)}>Rename</DropdownMenuItem>
                <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => actions.remove(folder)}>Delete folder</DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {open && count > 0 && <ul className="ml-3 space-y-0.5">{children}</ul>}
    </DropArea>
  );
};

const Heading = ({ children }: { children: ReactNode }) => <h2 className="px-2 py-1.5 text-xs font-semibold text-muted-foreground">{children}</h2>;

export const NotesList = ({ uid, notes, folders, users, selectedId, phone, onSelect, onCreate, noteActions, folderActions }: NotesListProps) => {
  const [search, setSearch] = useState('');
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }));

  const words = search.trim().toLowerCase();
  const found = words
    ? notes.filter((note) => `${note.title} ${JSON.stringify(note.content ?? '')}`.toLowerCase().includes(words))
    : notes;
  const targets = folders.filter((folder) => writable(folder, uid));
  const visible = new Set(folders.map(({ id }) => id));
  const loose = found.filter((note) => !note.folderId || !visible.has(note.folderId));
  const mine = loose.filter((note) => note.ownerId === uid);
  const shared = loose.filter((note) => note.ownerId !== uid);
  const byPin = (list: Note[]) => [...list].sort((a, b) => Number(!!b.isPinned) - Number(!!a.isPinned));
  const ownerOf = (note: Note) => {
    const owner = note.ownerId === uid ? null : users.find((user) => user.uid === note.ownerId);
    return owner?.displayName || owner?.email;
  };

  const rows = (list: Note[]) =>
    byPin(list).map((note) => (
      <NoteRow
        key={note.id} note={note} owner={ownerOf(note)} folders={targets} selected={note.id === selectedId} phone={phone}
        onOpen={() => onSelect(note)} actions={noteActions}
      />
    ));
  const folderRows = (list: Folder[]) =>
    list.map((folder) => {
      const inside = found.filter((note) => note.folderId === folder.id);
      return (words && !inside.length) ? null : (
        <FolderRow
          key={folder.id} folder={folder} mine={folder.ownerId === uid} canWrite={writable(folder, uid)} count={inside.length}
          onCreate={onCreate} actions={folderActions}
        >
          {rows(inside)}
        </FolderRow>
      );
    });
  const drop = ({ active, over }: DragEndEvent) => {
    const note = notes.find(({ id }) => id === active.id);
    if (!note || !over) {return;}
    const folderId = over.id === NO_FOLDER ? null : String(over.id);
    if ((note.folderId || null) !== folderId) {noteActions.move(note, folderId);}
  };

  const myFolders = folders.filter((folder) => folder.ownerId === uid);
  const sharedFolders = folders.filter((folder) => folder.ownerId !== uid);
  return (
    <nav aria-label="Notes" className="flex h-full min-h-0 flex-col">
      <div className="space-y-3 border-b border-sidebar-border/50 p-3">
        <div className="relative">
          <Search className="absolute left-3 z-10 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" aria-label="Search notes" placeholder="Search notes" value={search} onChange={(event) => setSearch(event.target.value)} className="h-9 pl-9" />
        </div>
        <div className="flex gap-2">
          <Button size="sm" className="flex-1 px-2" onClick={() => onCreate('text', null)}><Plus className="mr-1 h-4 w-4" /> Note</Button>
          <Button size="sm" variant="outline" className="flex-1 px-2" onClick={() => onCreate('canvas', null)}><PencilRuler className="mr-1 h-4 w-4" /> Canvas</Button>
          <Button size="sm" variant="outline" className="flex-1 px-2" onClick={folderActions.create}><FolderPlus className="mr-1 h-4 w-4" /> Folder</Button>
        </div>
      </div>
      <DndContext sensors={sensors} collisionDetection={pointerWithin} onDragEnd={drop}>
        <div className="flex-1 space-y-4 overflow-y-auto p-2">
          {words && !found.length && <p className="px-3 py-8 text-center text-sm text-muted-foreground">Nothing found for “{search.trim()}”.</p>}
          {!notes.length && !folders.length && (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">No notes yet. Write a note, or draw on a canvas.</p>
          )}
          {myFolders.length > 0 && <section>{!words && <Heading>Folders</Heading>}{folderRows(myFolders)}</section>}
          {(mine.length > 0 || (!words && myFolders.length > 0)) && (
            <DropArea id={NO_FOLDER}>
              <Heading>Notes</Heading>
              <ul className="min-h-8 space-y-0.5">{rows(mine)}</ul>
            </DropArea>
          )}
          {(shared.length > 0 || sharedFolders.length > 0) && (
            <section>
              {!(words && !found.length) && <Heading>Shared with me</Heading>}
              {folderRows(sharedFolders)}
              <ul className="space-y-0.5">{rows(shared)}</ul>
            </section>
          )}
        </div>
      </DndContext>
    </nav>
  );
};
