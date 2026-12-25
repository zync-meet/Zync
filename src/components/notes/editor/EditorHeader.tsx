import { format, isValid } from 'date-fns';
import { cn } from '@/lib/utils';
import type { Note } from '@/services/notesService';
import { CollaboratorAvatars } from '../CollaboratorAvatars';

/** `device`: kept here until there is a connection. */
export type SaveState = 'saved' | 'saving' | 'device' | 'failed';

const SAVE_TEXT: Record<SaveState, string> = {
  saved: 'Saved',
  saving: 'Saving...',
  device: 'Saved on this device',
  failed: 'Not saved',
};

interface EditorHeaderProps {
  note: Note;
  title: string;
  status: SaveState;
  isEditable: boolean;
  activeUsers: any[];
  onTitleChange: (title: string) => void;
}

export const EditorHeader = ({ note, title, status, isEditable, activeUsers, onTitleChange }: EditorHeaderProps) => {
  const created = new Date(note.createdAt);
  return (
    <div className="mb-8 border-b border-border/10 pb-6">
      <div className="mb-6 flex min-h-7 items-center justify-between gap-3 text-xs text-muted-foreground">
        <CollaboratorAvatars activeUsers={activeUsers} maxVisible={5} size="md" />
        <span role="status" className={cn('ml-auto', status === 'failed' && 'text-destructive')}>{isEditable ? SAVE_TEXT[status] : 'Read only'}</span>
      </div>
      <input
        aria-label="Title"
        value={title}
        maxLength={200}
        onChange={(event) => onTitleChange(event.target.value)}
        placeholder="Untitled"
        readOnly={!isEditable}
        className="w-full bg-transparent text-3xl font-bold tracking-tight outline-none placeholder:text-muted-foreground md:text-4xl"
      />
      {isValid(created) && <p className="mt-3 text-xs text-muted-foreground">Created {format(created, 'd MMM yyyy')}</p>}
    </div>
  );
};
