import { useState } from 'react';
import { User } from 'firebase/auth';
import { CalendarPlus, Loader2, Video } from 'lucide-react';
import { toast } from 'sonner';
import { Meeting, startMeeting } from '@/api/meetings';
import { MeetingDialog } from '@/components/meetings/MeetingDialog';
import { MeetingList } from '@/components/meetings/MeetingList';
import { Button } from '@/components/ui/button';
import { useMeetings } from '@/hooks/use-meetings';

interface MobileMeetProps {
  currentUser: User | null;
  usersList: any[];
}

const MobileMeet = ({ currentUser, usersList }: MobileMeetProps) => {
  const uid = currentUser?.uid;
  const { meetings, isLoading, isError, reload, remove } = useMeetings(uid);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Meeting | null>(null);
  const [starting, setStarting] = useState(false);

  const openDialog = (meeting: Meeting | null) => {
    setEditing(meeting);
    setDialogOpen(true);
  };

  const startNow = async () => {
    if (!uid) {return;}
    // Opened during the tap: phones block windows that are opened later.
    const callWindow = window.open('', '_blank');
    setStarting(true);
    try {
      const { meetingUrl } = await startMeeting(uid, []);
      if (callWindow) {
        callWindow.location.href = meetingUrl;
      } else {
        toast.success('Meeting ready. Tap Join to enter.');
      }
      reload();
    } catch (error) {
      callWindow?.close();
      toast.error((error as Error).message);
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 gap-2 border-b border-border/10 px-4 py-3">
        <Button className="flex-1 gap-2" onClick={startNow} disabled={starting}>
          {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Video className="h-4 w-4" />} Start now
        </Button>
        <Button variant="outline" className="flex-1 gap-2" onClick={() => openDialog(null)}>
          <CalendarPlus className="h-4 w-4" /> Schedule
        </Button>
      </div>
      <div className="flex-1 overflow-y-auto px-4 py-4">
        <MeetingList
          meetings={meetings}
          isLoading={isLoading}
          isError={isError}
          onRetry={reload}
          users={usersList}
          currentUid={uid}
          onEdit={openDialog}
          onDelete={remove}
        />
      </div>
      <MeetingDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        meeting={editing}
        currentUid={uid}
        users={usersList}
        onSaved={reload}
      />
    </div>
  );
};

export default MobileMeet;
