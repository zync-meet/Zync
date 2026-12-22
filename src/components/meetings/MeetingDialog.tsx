import { FormEvent, useEffect, useState } from 'react';
import { format } from 'date-fns';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Meeting, scheduleMeeting, updateMeeting } from '@/api/meetings';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { meetingTimes, nextHalfHour } from '@/lib/meetings';
import { toDay } from '@/lib/tasks';
import { getUserName } from '@/lib/utils';

const LENGTHS = [15, 30, 45, 60, 90, 120];
const lengthLabel = (minutes: number) =>
  minutes < 60 ? `${minutes} minutes` : `${minutes / 60} hour${minutes === 60 ? '' : 's'}`;

interface MeetingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The meeting to change. Without it, a new one is scheduled. */
  meeting?: Meeting | null;
  currentUid?: string;
  users: any[];
  onSaved: () => void;
}

const emptyForm = () => {
  const start = nextHalfHour();
  return { title: '', description: '', day: toDay(start), time: format(start, 'HH:mm'), minutes: 30, people: [] as string[] };
};

const formFrom = (meeting: Meeting) => {
  const start = new Date(meeting.startTime);
  const end = meeting.endTime ? new Date(meeting.endTime) : new Date(+start + 60 * 60000);
  return {
    title: meeting.title,
    description: meeting.description || '',
    day: toDay(start),
    time: format(start, 'HH:mm'),
    minutes: Math.round((+end - +start) / 60000),
    people: meeting.participants.flatMap((person) => (person.uid ? [person.uid] : [])),
  };
};

export const MeetingDialog = ({ open, onOpenChange, meeting, currentUid, users, onSaved }: MeetingDialogProps) => {
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {setForm(meeting ? formFrom(meeting) : emptyForm());}
    // A background refresh of the list must not reset what is being typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, meeting?.id]);

  const change = (changes: Partial<ReturnType<typeof emptyForm>>) => setForm((current) => ({ ...current, ...changes }));

  // People already invited stay listed even if they have since left the team.
  const invitedOnly = (meeting?.participants || [])
    .filter((person) => person.uid && !users.some((user) => user.uid === person.uid))
    .map((person) => ({ uid: person.uid!, displayName: person.name || 'Unknown' }));
  const people = [...users.filter((user) => user.uid !== currentUid), ...invitedOnly];
  const lengths = LENGTHS.includes(form.minutes) ? LENGTHS : [...LENGTHS, form.minutes].sort((a, b) => a - b);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const times = meetingTimes(form.day, form.time, form.minutes);
    if (!times) {
      toast.error('Choose a date and a time.');
      return;
    }
    if (!meeting && new Date(times.endTime) < new Date()) {
      toast.error('That time has already passed.');
      return;
    }
    setSaving(true);
    try {
      const fields = { title: form.title.trim(), description: form.description, participantIds: form.people, ...times };
      await (meeting ? updateMeeting(meeting.id, fields) : scheduleMeeting(fields));
      toast.success(meeting ? 'Meeting updated' : 'Meeting scheduled');
      onOpenChange(false);
      onSaved();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{meeting ? 'Edit meeting' : 'Schedule a meeting'}</DialogTitle>
          <DialogDescription>
            Times are in your time zone ({Intl.DateTimeFormat().resolvedOptions().timeZone}). Everyone sees the meeting in their own.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="meeting-title">Title</Label>
            <Input
              id="meeting-title"
              required
              maxLength={200}
              placeholder="Weekly sync"
              value={form.title}
              onChange={(event) => change({ title: event.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="meeting-day">Date</Label>
              <Input id="meeting-day" type="date" required value={form.day} onChange={(event) => change({ day: event.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="meeting-time">Time</Label>
              <Input id="meeting-time" type="time" required value={form.time} onChange={(event) => change({ time: event.target.value })} />
            </div>
            <div className="col-span-2 space-y-1.5 sm:col-span-1">
              <Label htmlFor="meeting-length">Length</Label>
              <Select value={String(form.minutes)} onValueChange={(value) => change({ minutes: Number(value) })}>
                <SelectTrigger id="meeting-length"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {lengths.map((minutes) => (
                    <SelectItem key={minutes} value={String(minutes)}>{lengthLabel(minutes)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="meeting-description">What is it about? (optional)</Label>
            <Textarea
              id="meeting-description"
              maxLength={5000}
              value={form.description}
              onChange={(event) => change({ description: event.target.value })}
            />
          </div>
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">People to invite</legend>
            {people.length === 0 ? (
              <p className="text-sm text-muted-foreground">Add people on the People page first.</p>
            ) : (
              <div className="max-h-40 overflow-y-auto rounded-md border px-3">
                {people.map((person) => (
                  <label key={person.uid} className="flex min-h-10 cursor-pointer items-center gap-3 text-sm">
                    <Checkbox
                      checked={form.people.includes(person.uid)}
                      onCheckedChange={(checked) => change({
                        people: checked ? [...form.people, person.uid] : form.people.filter((uid) => uid !== person.uid),
                      })}
                    />
                    <span className="truncate">{getUserName(person)}</span>
                  </label>
                ))}
              </div>
            )}
          </fieldset>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Close</Button>
            <Button type="submit" disabled={saving || !form.title.trim()}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {meeting ? 'Save' : 'Schedule'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
