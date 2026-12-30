import { useState } from 'react';
import { CalendarPlus, Video } from 'lucide-react';
import type { Meeting } from '@/api/meetings';
import { MeetingDialog } from '@/components/meetings/MeetingDialog';
import { MeetingList } from '@/components/meetings/MeetingList';
import { StartMeetingDialog } from '@/components/meetings/StartMeetingDialog';
import { Button } from '@/components/ui/button';
import { useMeetings } from '@/hooks/use-meetings';
import { useTeams } from '@/hooks/useTeams';

interface MeetViewProps {
  uid?: string;
  users: any[];
  /** Made-up meetings for the front page. */
  sample?: Meeting[];
}

/** Calls: start one now, or plan one. On a computer and on a phone. */
const MeetView = ({ uid, users, sample }: MeetViewProps) => {
  const { meetings, isLoading, error, busy, reload, remove } = useMeetings(uid, !sample);
  const { data: teams = [] } = useTeams(!sample);
  const [editing, setEditing] = useState<Meeting | 'new' | null>(null);
  const [starting, setStarting] = useState(false);
  const people = users.filter((person) => person.uid !== uid);
  const edit = (meeting: Meeting | 'new') => !sample && setEditing(meeting);

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-7xl space-y-6 p-4 md:space-y-8 md:p-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <p className="max-w-lg text-sm text-muted-foreground md:text-base">
            Start a video call now, or plan one. People you invite see it here and in their calendar.
          </p>
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={() => edit('new')}><CalendarPlus className="mr-2 h-4 w-4" /> Schedule</Button>
            <Button className="flex-1" onClick={() => !sample && setStarting(true)}><Video className="mr-2 h-4 w-4" /> Start now</Button>
          </div>
        </div>
        <MeetingList
          meetings={sample || meetings}
          isLoading={!sample && isLoading}
          error={error}
          busy={busy}
          onRetry={reload}
          users={users}
          currentUid={uid}
          onEdit={edit}
          onDelete={(meeting) => !sample && remove(meeting)}
        />
      </div>
      {uid && starting && <StartMeetingDialog uid={uid} people={people} teams={teams} onClose={() => setStarting(false)} onStarted={reload} />}
      <MeetingDialog
        open={!!editing}
        onOpenChange={(open) => !open && setEditing(null)}
        meeting={editing === 'new' ? null : editing}
        people={people}
        teams={teams}
        onSaved={reload}
      />
    </div>
  );
};

export default MeetView;
