import { Video } from 'lucide-react';
import { Meeting } from '@/api/meetings';
import { LoadFailed } from '@/components/LoadFailed';
import { ViewLoading } from '@/loading/ViewLoading';
import { MeetingCard } from './MeetingCard';

interface MeetingListProps {
  meetings: Meeting[];
  isLoading?: boolean;
  error: Error | null;
  busy?: boolean;
  onRetry: () => void;
  users: any[];
  currentUid?: string;
  onEdit: (meeting: Meeting) => void;
  onDelete: (meeting: Meeting) => void;
}

const GROUPS = [
  { title: 'Happening now', statuses: ['live'] },
  { title: 'Coming up', statuses: ['scheduled'] },
  { title: 'Past meetings', statuses: ['ended', 'cancelled'] },
];

export const MeetingList = ({ meetings, isLoading, error, busy, onRetry, ...card }: MeetingListProps) => {
  if (isLoading) {return <ViewLoading />;}
  if (error && meetings.length === 0) {return <LoadFailed error={error} busy={busy} onRetry={onRetry} />;}
  if (meetings.length === 0) {
    return (
      <div className="flex flex-col items-center rounded-2xl border border-dashed py-12 text-center text-muted-foreground">
        <Video className="mb-2 h-8 w-8 opacity-50" />
        <p>No meetings yet. Start one now, or schedule one for later.</p>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      {GROUPS.map(({ title, statuses }) => {
        const group = meetings.filter((meeting) => statuses.includes(meeting.status));
        return group.length > 0 && (
          <section key={title} className="space-y-3">
            <h2 className="font-semibold">{title}</h2>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {group.map((meeting) => <MeetingCard key={meeting.id} meeting={meeting} {...card} />)}
            </div>
          </section>
        );
      })}
    </div>
  );
};
