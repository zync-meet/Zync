import { Copy, Edit, FolderInput, MoreHorizontal, Pin, Share2, Trash } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent,
  DropdownMenuSubTrigger, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { Folder, Note } from '@/services/notesService';

export interface NoteActions {
  rename: (note: Note) => void;
  pin: (note: Note) => void;
  share: (note: Note) => void;
  move: (note: Note, folderId: string | null) => void;
  duplicate: (note: Note) => void;
  remove: (note: Note) => void;
}

export const isOwner = (note: Note) => !note.myAccess || note.myAccess === 'owner';

/** Everything a person can do with a note, apart from writing in it. `folders`: the ones they can put it in. */
export const NoteMenu = ({ note, folders, actions, className }: { note: Note; folders: Folder[]; actions: NoteActions; className?: string }) => {
  const others = folders.filter((folder) => folder.id !== note.folderId);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className={className} aria-label={`More for ${note.title || 'Untitled'}`}>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {note.myAccess !== 'viewer' && (
          <DropdownMenuItem onSelect={() => actions.rename(note)}><Edit className="mr-2 h-4 w-4" /> Rename</DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => actions.pin(note)}><Pin className="mr-2 h-4 w-4" /> {note.isPinned ? 'Unpin' : 'Pin'}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => actions.share(note)}><Share2 className="mr-2 h-4 w-4" /> Share</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => actions.duplicate(note)}><Copy className="mr-2 h-4 w-4" /> Duplicate</DropdownMenuItem>
        {isOwner(note) && (
          <>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger><FolderInput className="mr-2 h-4 w-4" /> Move to folder</DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-w-56">
                {note.folderId && <DropdownMenuItem onSelect={() => actions.move(note, null)}>No folder</DropdownMenuItem>}
                {others.map((folder) => (
                  <DropdownMenuItem key={folder.id} onSelect={() => actions.move(note, folder.id)}><span className="truncate">{folder.name}</span></DropdownMenuItem>
                ))}
                {!note.folderId && !others.length && <DropdownMenuItem disabled>No folders yet</DropdownMenuItem>}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => actions.remove(note)}>
              <Trash className="mr-2 h-4 w-4" /> Delete
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
