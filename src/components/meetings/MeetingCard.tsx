import { Link as LinkIcon, Pencil, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Meeting } from '@/api/meetings';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { formatMeetingTime } from '@/lib/meetings';
import { cn, getFullUrl } from '@/lib/utils';

const MAX_FACES = 4;

const STATUS = {
  live: { label: 'Now', className: 'bg-red-500/10 text-red-600 dark:text-red-400' },
  scheduled: { label: 'Coming up', className: 'bg-blue-500/10 text-blue-600 dark:text-blue-400' },
  ended: { label: 'Ended', className: 'bg-muted text-muted-foreground' },
  cancelled: { label: 'Cancelled', className: 'bg-muted text-muted-foreground' },
};

interface MeetingCardProps {
  meeting: Meeting;
  users: any[];
  currentUid?: string;
  onEdit: (meeting: Meeting) => void;
  onDelete: (meeting: Meeting) => void;
}

export const MeetingCard = ({ meeting, users, currentUid, onEdit, onDelete }: MeetingCardProps) => {
  const isOrganizer = meeting.organizerId === currentUid;
  const isOver = meeting.status === 'ended' || meeting.status === 'cancelled';
  const status = STATUS[meeting.status];
  const participants = meeting.participants || [];

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(meeting.meetLink);
      toast.success('Meeting link copied');
    } catch {
      toast.error('Could not copy the link');
    }
  };

  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-border/20 bg-card/50 p-4" aria-label={meeting.title}>
      <div className="flex items-center justify-between gap-2">
        <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', status.className)}>{status.label}</span>
        <span className="text-right text-xs text-muted-foreground">{formatMeetingTime(meeting.startTime, meeting.endTime)}</span>
      </div>
      <div className="min-w-0 flex-1">
        <h3 className="break-words font-semibold">{meeting.title}</h3>
        <p className="text-sm text-muted-foreground">Organized by {isOrganizer ? 'you' : meeting.organizerName || 'Unknown'}</p>
        {meeting.description && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{meeting.description}</p>}
      </div>
      <div className="flex items-center justify-between gap-2">
        <div className="flex -space-x-2" title={participants.map((person) => person.name).filter(Boolean).join(', ')}>
          {participants.slice(0, MAX_FACES).map((person, index) => (
            <Avatar key={person.uid || index} className="h-7 w-7 border-2 border-background">
              <AvatarImage src={getFullUrl(users.find((user) => user.uid === person.uid)?.photoURL)} alt="" />
              <AvatarFallback className="text-[9px]">{(person.name || '?').slice(0, 2).toUpperCase()}</AvatarFallback>
            </Avatar>
          ))}
          {participants.length > MAX_FACES && (
            <span className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-background bg-muted text-[10px]">
              +{participants.length - MAX_FACES}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {isOrganizer && !isOver && (
            <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Edit ${meeting.title}`} onClick={() => onEdit(meeting)}>
              <Pencil className="h-4 w-4" />
            </Button>
          )}
          {isOrganizer && (
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 hover:text-destructive"
              aria-label={`${isOver ? 'Delete' : 'Cancel'} ${meeting.title}`}
              onClick={() => onDelete(meeting)}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
          {!isOver && meeting.meetLink && (
            <>
              <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Copy meeting link" onClick={copyLink}>
                <LinkIcon className="h-4 w-4" />
              </Button>
              <Button size="sm" asChild>
                <a href={meeting.meetLink} target="_blank" rel="noreferrer">Join</a>
              </Button>
            </>
          )}
        </div>
      </div>
    </article>
  );
};
