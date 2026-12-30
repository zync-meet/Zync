import { Check, CheckCheck, Copy, FolderKanban, MoreHorizontal, Pencil, Reply, Trash2 } from 'lucide-react';
import { format } from 'date-fns';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { ChatMessage, ChatPerson } from '@/lib/chat';
import { cn } from '@/lib/utils';
import { ChatImage, FileLink } from './ChatFile';
import { PersonAvatar } from './PersonAvatar';

export const QUICK_REACTIONS = ['👍', '❤️', '😂', '🎉', '😮', '✅'];

interface MessageRowProps {
  message: ChatMessage;
  me: string;
  people: ChatPerson[];
  /** Groups and projects show who wrote each message. */
  inRoom: boolean;
  first: boolean;
  highlighted: boolean;
  onReact: (emoji: string) => void;
  onReply: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onJump: (messageId: string) => void;
  onJoinProject: () => void;
}

const LINK = /(https?:\/\/[^\s<]+[^\s<.,;:!?)\]}'"])/g;

/** Text with its web addresses as links. */
export function MessageText({ text }: { text: string }) {
  return (
    <p className="whitespace-pre-wrap break-words text-sm">
      {text.split(LINK).map((part, index) =>
        index % 2 ? (
          <a key={index} href={part} target="_blank" rel="noopener noreferrer" className="break-all underline">{part}</a>
        ) : part
      )}
    </p>
  );
}

const DeliveryMark = ({ message }: { message: ChatMessage }) => {
  const [Icon, label] = message.seen ? [CheckCheck, 'Seen'] : message.delivered ? [CheckCheck, 'Delivered'] : [Check, 'Sent'];
  return <Icon role="img" aria-label={label} className={cn('h-3 w-3', message.seen && 'text-sky-500')} />;
};

export function MessageRow({
  message, me, people, inRoom, first, highlighted, onReact, onReply, onEdit, onDelete, onJump, onJoinProject,
}: MessageRowProps) {
  const mine = message.senderId === me;
  const nameOf = (uid: string) => (uid === me ? 'You' : people.find((person) => person.uid === uid)?.name || 'Someone');
  const reactions = message.reactions || [];

  return (
    <li id={`message-${message.id}`} className={cn('group flex gap-2', mine && 'flex-row-reverse', first ? 'mt-3' : 'mt-0.5')}>
      {inRoom && !mine && (
        <span className="w-7 shrink-0">
          {first && <PersonAvatar name={message.senderName} photoURL={message.senderPhotoURL} className="h-7 w-7" />}
        </span>
      )}
      <div className={cn('flex min-w-0 max-w-[78%] flex-col', mine && 'items-end')}>
        {inRoom && !mine && first && <span className="mb-0.5 px-1 text-xs text-muted-foreground">{message.senderName}</span>}
        <div
          className={cn(
            'min-w-0 max-w-full rounded-2xl px-3 py-2 transition-shadow',
            mine ? 'bg-foreground text-background' : 'bg-secondary text-secondary-foreground',
            highlighted && 'ring-2 ring-sky-500'
          )}
        >
          {message.deletedAt ? (
            <p className="text-sm italic opacity-60">This message was deleted</p>
          ) : (
            <>
              {message.replyTo && (
                <button
                  type="button"
                  onClick={() => onJump(message.replyTo!.id)}
                  className="mb-1 block w-full rounded border-l-2 border-current bg-muted-foreground/15 px-2 py-1 text-left text-xs opacity-75 hover:opacity-100"
                >
                  <span className="font-semibold">{nameOf(message.replyTo.senderId) === 'Someone' ? message.replyTo.senderName : nameOf(message.replyTo.senderId)}</span>
                  <span className="line-clamp-2 break-words">{message.replyTo.text}</span>
                </button>
              )}
              {message.type === 'project-invite' && (
                <div className="mb-1 flex flex-col gap-2 rounded-lg border border-muted-foreground/40 p-2">
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    <FolderKanban className="h-4 w-4 shrink-0" /> {message.projectName || 'Project'}
                  </span>
                  {message.inviteUsedAt ? (
                    <span className="text-xs opacity-70">Accepted</span>
                  ) : !mine && (
                    <Button size="sm" variant="outline" className="h-7 text-foreground" onClick={onJoinProject}>Join project</Button>
                  )}
                </div>
              )}
              {message.type === 'image' && message.fileUrl && <ChatImage message={message} className={message.text ? 'mb-1' : undefined} />}
              {message.type === 'file' && message.fileUrl && <FileLink message={message} className="bg-muted-foreground/15" />}
              {message.text && <MessageText text={message.text} />}
            </>
          )}
          <div className="mt-0.5 flex items-center justify-end gap-1 text-[10px] opacity-70">
            {message.editedAt && !message.deletedAt && <span>edited</span>}
            <time dateTime={message.createdAt}>{format(new Date(message.createdAt), 'HH:mm')}</time>
            {mine && !inRoom && !message.deletedAt && <DeliveryMark message={message} />}
          </div>
        </div>
        {reactions.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {reactions.map(({ emoji, users }) => (
              <button
                key={emoji}
                type="button"
                onClick={() => onReact(emoji)}
                aria-pressed={users.includes(me)}
                title={users.map(nameOf).join(', ')}
                aria-label={`${emoji} from ${users.map(nameOf).join(', ')}`}
                className={cn(
                  'rounded-full border px-1.5 py-0.5 text-xs',
                  users.includes(me) ? 'border-sky-500 bg-sky-500/10' : 'border-border bg-card'
                )}
              >
                {emoji} {users.length}
              </button>
            ))}
          </div>
        )}
      </div>
      {!message.deletedAt && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Message options"
              className="h-7 w-7 shrink-0 self-center opacity-0 focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-50"
            >
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align={mine ? 'end' : 'start'}>
            <div className="flex">
              {QUICK_REACTIONS.map((emoji) => (
                <DropdownMenuItem key={emoji} onSelect={() => onReact(emoji)} aria-label={`React with ${emoji}`} className="px-1.5 text-lg">
                  {emoji}
                </DropdownMenuItem>
              ))}
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onReply}><Reply className="mr-2 h-4 w-4" /> Reply</DropdownMenuItem>
            {message.text && (
              <DropdownMenuItem onSelect={() => navigator.clipboard?.writeText(message.text!)}><Copy className="mr-2 h-4 w-4" /> Copy text</DropdownMenuItem>
            )}
            {mine && message.text && <DropdownMenuItem onSelect={onEdit}><Pencil className="mr-2 h-4 w-4" /> Edit</DropdownMenuItem>}
            {mine && (
              <DropdownMenuItem onSelect={onDelete} className="text-destructive"><Trash2 className="mr-2 h-4 w-4" /> Delete</DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  );
}
