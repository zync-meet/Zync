import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiRequest } from '@/lib/api-request';
import { cachedRequest } from '@/lib/cached-request';
import { waitingItems } from '@/lib/outbox';
import { type Folder, type Note, updateNote } from '@/services/notesService';

const withId = <T extends { id: string; _id?: string }>(item: T): T => ({ ...item, id: item.id || item._id! });

const fetchNotes = async (): Promise<Note[]> => {
  const [notes, waiting] = await Promise.all([cachedRequest<Note[]>('notes', '/api/notes'), waitingItems()]);
  // What was changed here and is not sent yet stays visible.
  return notes.map(withId).map((note) =>
    waiting.filter((item) => item.kind === 'note' && item.scope === note.id && !item.error).reduce((newest, { body }) => ({ ...newest, ...body }), note));
};

const fetchFolders = async () => (await cachedRequest<Folder[]>('folders', '/api/notes/folders')).map(withId);

/** Others can change these too, so they are asked for again from time to time. */
const LIST = { refetchInterval: 30_000, refetchOnMount: 'always', refetchOnWindowFocus: 'always', meta: { onlyInMemory: true } } as const;

/** The notes and folders of this person, and everything they can do with them. `sample`: made-up ones, for the front page. */
export const useNotes = (uid?: string, sample?: { notes: Note[]; folders: Folder[] }) => {
  const queryClient = useQueryClient();
  const enabled = !!uid && !sample;
  const notes = useQuery({ queryKey: ['notes', uid], queryFn: fetchNotes, enabled, ...LIST });
  const folders = useQuery({ queryKey: ['folders', uid], queryFn: fetchFolders, enabled, ...LIST });

  return useMemo(() => {
    const change = <T,>(key: 'notes' | 'folders', update: (items: T[]) => T[]) => {
      // A list that is on its way does not know about this change yet.
      queryClient.cancelQueries({ queryKey: [key, uid] });
      queryClient.setQueryData<T[]>([key, uid], (items) => update(items || []));
    };
    const patchNote = (id: string, changes: Partial<Note>) =>
      change<Note>('notes', (items) => items.map((note) => (note.id === id ? { ...note, ...changes } : note)));
    /** Runs an action, and says so when it did not work. Nothing happens in the sample. */
    const attempt = async <T,>(action: () => Promise<T>): Promise<T | null> => {
      if (sample) {return null;}
      try {
        return await action();
      } catch (error) {
        toast.error((error as Error).message);
        return null;
      }
    };
    const addNote = (path: string, body?: unknown) =>
      attempt(async () => {
        const note: Note = { ...withId(await apiRequest<Note>(path, { method: 'POST', body })), myAccess: 'owner' };
        change<Note>('notes', (items) => [note, ...items]);
        return note;
      });

    return {
      patchNote,
      updateNote: (note: Note, changes: Pick<Partial<Note>, 'title' | 'folderId' | 'isPinned'>) =>
        attempt(async () => {
          patchNote(note.id, changes);
          try {
            await updateNote(note.id, changes);
          } catch (error) {
            patchNote(note.id, { title: note.title, folderId: note.folderId, isPinned: note.isPinned });
            throw error;
          }
        }),
      createNote: (kind: 'text' | 'canvas', folderId: string | null) =>
        addNote('/api/notes', { title: kind === 'canvas' ? 'Untitled canvas' : 'Untitled', kind, folderId, content: [] }),
      duplicateNote: (note: Note) => addNote(`/api/notes/${note.id}/duplicate`),
      deleteNote: (note: Note) =>
        attempt(async () => {
          await apiRequest(`/api/notes/${note.id}`, { method: 'DELETE' });
          change<Note>('notes', (items) => items.filter(({ id }) => id !== note.id));
        }),
      createFolder: (name: string) =>
        attempt(async () => {
          const folder = withId(await apiRequest<Folder>('/api/notes/folders', { method: 'POST', body: { name } }));
          change<Folder>('folders', (items) => [folder, ...items]);
          return folder;
        }),
      renameFolder: (folder: Folder, name: string) =>
        attempt(async () => {
          await apiRequest(`/api/notes/folders/${folder.id}`, { method: 'PUT', body: { name } });
          change<Folder>('folders', (items) => items.map((item) => (item.id === folder.id ? { ...item, name } : item)));
          return folder;
        }),
      deleteFolder: (folder: Folder) =>
        attempt(async () => {
          await apiRequest(`/api/notes/folders/${folder.id}`, { method: 'DELETE' });
          change<Folder>('folders', (items) => items.filter(({ id }) => id !== folder.id));
          await queryClient.invalidateQueries({ queryKey: ['notes', uid] });
        }),
      notes: sample?.notes || notes.data || [],
      folders: sample?.folders || folders.data || [],
      loading: enabled && notes.isPending,
      busy: notes.isFetching,
      /** Only when there is nothing to show. Later failures keep what is on the screen. */
      error: notes.data ? null : notes.error,
      reload: () => Promise.all([notes.refetch(), folders.refetch()]),
    };
  }, [queryClient, uid, sample, enabled, notes, folders]);
};

export type NotesApi = ReturnType<typeof useNotes>;
