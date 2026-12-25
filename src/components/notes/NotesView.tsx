import { type FormEvent, useEffect, useRef, useState } from 'react';
import { ArrowLeft, FilePenLine, Share2 } from 'lucide-react';
import { toast } from 'sonner';
import { LoadFailed } from '@/components/LoadFailed';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useConfirm } from '@/hooks/use-confirm';
import { useNotes } from '@/hooks/useNotes';
import { ViewLoading } from '@/loading/ViewLoading';
import type { Folder, Note } from '@/services/notesService';
import { type NoteActions, NoteMenu } from './NoteMenu';
import { NotesList } from './NotesList';
import { OpenNote } from './OpenNote';
import { ShareDialog, type ShareDialogTarget } from './ShareDialog';

interface NotesViewProps {
  user: { uid: string; displayName?: string; email?: string; photoURL?: string } | null;
  users?: any[];
  /** Opens this note at the start, from a link. */
  initialNoteId?: string | null;
  onInitialNoteConsumed?: () => void;
  /** Shows the list or the note, one at a time. */
  phone?: boolean;
  /** Made-up notes for the front page. */
  sample?: { notes: Note[]; folders: Folder[] };
}

interface Naming {
  title: string;
  value: string;
  save: (name: string) => Promise<unknown>;
}

const NameDialog = ({ naming, onClose }: { naming: Naming; onClose: () => void }) => {
  const [name, setName] = useState(naming.value);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    // Without an answer it did not work. What was typed stays, to try again.
    if ((await naming.save(name.trim())) !== null) {onClose();}
    setBusy(false);
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{naming.title}</DialogTitle>
            <DialogDescription className="sr-only">Type a name.</DialogDescription>
          </DialogHeader>
          <Input aria-label="Name" value={name} maxLength={100} autoFocus onFocus={(event) => event.target.select()} onChange={(event) => setName(event.target.value)} />
          <DialogFooter>
            <Button type="submit" disabled={busy || !name.trim()}>Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

/** Notes and canvases, on a computer and on a phone. */
export const NotesView = ({ user, users = [], initialNoteId, onInitialNoteConsumed, phone, sample }: NotesViewProps) => {
  const api = useNotes(user?.uid, sample);
  const { notes, folders, loading, error } = api;
  const { confirm } = useConfirm();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [naming, setNaming] = useState<Naming | null>(null);
  const [shareTarget, setShareTarget] = useState<ShareDialogTarget | null>(null);
  const selected = notes.find(({ id }) => id === selectedId);

  const openedLinkRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialNoteId || loading || error || openedLinkRef.current === initialNoteId) {return;}
    openedLinkRef.current = initialNoteId;
    if (notes.some(({ id }) => id === initialNoteId)) {
      setSelectedId(initialNoteId);
    } else {
      toast.error('This note was deleted, or it is not shared with you.');
    }
    onInitialNoteConsumed?.();
  }, [initialNoteId, loading, error, notes, onInitialNoteConsumed]);

  const creatingRef = useRef(false);
  const create = async (kind: 'text' | 'canvas', folderId: string | null = null) => {
    if (creatingRef.current) {return;}
    creatingRef.current = true;
    const note = await api.createNote(kind, folderId);
    creatingRef.current = false;
    if (note) {setSelectedId(note.id);}
  };
  const createRef = useRef(create);
  createRef.current = create;
  useEffect(() => {
    if (!phone) {return;}
    const add = () => createRef.current('text');
    window.addEventListener('mobile-notes-new', add);
    return () => window.removeEventListener('mobile-notes-new', add);
  }, [phone]);

  const noteActions: NoteActions = {
    rename: (note) => setNaming({ title: 'Rename note', value: note.title, save: (title) => api.updateNote(note, { title }) }),
    pin: (note) => api.updateNote(note, { isPinned: !note.isPinned }),
    share: (note) => setShareTarget({ kind: 'note', id: note.id, name: note.title || 'Untitled', canManage: note.ownerId === user?.uid }),
    move: (note, folderId) => api.updateNote(note, { folderId }),
    duplicate: async (note) => {
      const copy = await api.duplicateNote(note);
      if (copy) {setSelectedId(copy.id);}
    },
    remove: async (note) => {
      const sure = await confirm({
        title: 'Delete note',
        description: `“${note.title || 'Untitled'}” is deleted for everyone who can open it.`,
        checkboxLabel: 'I confirm I want to delete this note',
      });
      if (sure) {await api.deleteNote(note);}
    },
  };
  const folderActions = {
    create: () => setNaming({ title: 'New folder', value: '', save: api.createFolder }),
    rename: (folder: Folder) => setNaming({ title: 'Rename folder', value: folder.name, save: (name) => api.renameFolder(folder, name) }),
    share: (folder: Folder) => setShareTarget({ kind: 'folder', id: folder.id, name: folder.name, canManage: folder.ownerId === user?.uid }),
    remove: async (folder: Folder) => {
      const sure = await confirm({
        title: 'Delete folder',
        description: `“${folder.name}” and your notes in it are deleted. Notes that others put there stay with them.`,
        checkboxLabel: 'I confirm I want to delete this folder',
      });
      if (sure) {await api.deleteFolder(folder);}
    },
  };

  if (loading) {return <ViewLoading />;}
  if (error) {return <LoadFailed error={error} busy={api.busy} onRetry={api.reload} />;}

  const place = selected && (folders.find(({ id }) => id === selected.folderId)?.name || (selected.ownerId === user?.uid ? 'Notes' : 'Shared with me'));
  const targets = folders.filter((folder) => folder.ownerId === user?.uid || folder.collaboratorRoles?.[user?.uid || ''] === 'editor');
  return (
    <div className="flex h-full overflow-hidden">
      {!(phone && selected) && (
        <div className={phone ? 'w-full' : 'w-[300px] shrink-0 border-r border-sidebar-border bg-sidebar-background'}>
          <NotesList
            uid={user?.uid} notes={notes} folders={folders} users={users} selectedId={selectedId} phone={phone}
            onSelect={(note) => setSelectedId(note.id)} onCreate={create} noteActions={noteActions} folderActions={folderActions}
          />
        </div>
      )}
      {selected && user ? (
        <section aria-label={selected.title || 'Untitled'} className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-12 shrink-0 items-center gap-1 border-b border-border/10 px-4">
            {phone ? (
              <Button variant="ghost" size="sm" className="-ml-3 mr-auto gap-2" onClick={() => setSelectedId(null)}><ArrowLeft className="h-4 w-4" /> Notes</Button>
            ) : (
              <span className="mr-auto min-w-0 truncate text-sm text-muted-foreground">{place}</span>
            )}
            <Button variant="ghost" size="sm" className="gap-2" onClick={() => noteActions.share(selected)}><Share2 className="h-4 w-4" /> Share</Button>
            <NoteMenu note={selected} folders={targets} actions={noteActions} className="h-9 w-9" />
          </header>
          <div className="min-h-0 flex-1">
            <OpenNote key={selected.id} note={selected} user={user} onUpdate={({ id, title }) => api.patchNote(id, { title })} />
          </div>
        </section>
      ) : !phone && (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
          <FilePenLine className="h-10 w-10 text-muted-foreground" />
          <p className="max-w-xs text-sm text-muted-foreground">{notes.length ? 'Choose a note on the left, or start a new one.' : 'Write down what you want to keep, alone or together.'}</p>
          <Button onClick={() => create('text')}>New note</Button>
        </div>
      )}
      {naming && <NameDialog key={naming.title + naming.value} naming={naming} onClose={() => setNaming(null)} />}
      <ShareDialog target={shareTarget} users={users} onClose={() => setShareTarget(null)} />
    </div>
  );
};
