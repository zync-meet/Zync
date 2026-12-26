import { format } from 'date-fns';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { CalendarEntry } from '@/lib/calendar-entries';
import { formatMeetingTime } from '@/lib/meetings';

/** Details of a meeting or a Google event. Tasks open in their own dialog. */
export const EntryDialog = ({ entry, onClose }: { entry: CalendarEntry | null; onClose: () => void }) => {
  const navigate = useNavigate();
  if (!entry) {return null;}
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="break-words pr-6">{entry.title}</DialogTitle>
          <DialogDescription>
            {entry.allDay
              ? format(entry.start, 'EEEE d MMMM yyyy')
              : formatMeetingTime(entry.start.toISOString(), entry.end.toISOString())}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          {entry.type === 'meeting' && <Button variant="outline" onClick={() => navigate('/dashboard/meet')}>All meetings</Button>}
          {entry.url && (
            <Button asChild>
              <a href={entry.url} target="_blank" rel="noreferrer">
                {entry.type === 'meeting' ? 'Join' : 'Open in Google Calendar'}
              </a>
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
