import { type FormEvent, useState } from 'react';
import { toast } from 'sonner';
import { startMeeting } from '@/api/meetings';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { Team } from '@/hooks/useTeams';
import { PeoplePicker } from './PeoplePicker';

/** Starts a call now, alone or with others. */
export const StartMeetingDialog = ({ uid, people, teams, onClose, onStarted }: {
  uid: string;
  people: any[];
  teams: Team[];
  onClose: () => void;
  onStarted: () => void;
}) => {
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const start = async (event: FormEvent) => {
    event.preventDefault();
    // Opened during the click: browsers block windows that are opened later.
    const callWindow = window.open('', '_blank');
    setBusy(true);
    setError('');
    try {
      const { meetingUrl } = await startMeeting(uid, chosen);
      if (callWindow) {
        callWindow.location.href = meetingUrl;
      } else {
        toast.success('The meeting is ready. Press Join to enter.');
      }
      onStarted();
      onClose();
    } catch (failure) {
      callWindow?.close();
      setError((failure as Error).message);
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <form onSubmit={start} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Start a meeting now</DialogTitle>
            <DialogDescription>People you choose are told right away. You can also start alone and share the link.</DialogDescription>
          </DialogHeader>
          <PeoplePicker people={people} teams={teams} value={chosen} onChange={setChosen} />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="submit" disabled={busy}>
              {busy ? 'Starting...' : chosen.length ? `Start with ${chosen.length} ${chosen.length === 1 ? 'person' : 'people'}` : 'Start alone'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
