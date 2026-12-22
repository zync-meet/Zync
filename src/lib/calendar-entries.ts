import { addDays } from 'date-fns';
import type { CalendarData, Holiday } from '@/api/calendar';
import { parseDay, taskKey } from '@/lib/tasks';

export interface CalendarEntry {
  key: string;
  type: 'task' | 'meeting' | 'google' | 'holiday';
  title: string;
  /** Local time. `end` is not included, so an all-day entry ends at the next midnight. */
  start: Date;
  end: Date;
  allDay: boolean;
  detail?: string;
  done?: boolean;
  taskId?: string;
  /** A page outside the app: the call itself, or the event in Google Calendar. */
  url?: string | null;
}

export interface CalendarOptions {
  /** Only tasks given to this person. Undefined shows everyone's. */
  onlyUid?: string;
  holidays?: Holiday[];
}

const allDay = (from?: string, to?: string) => {
  const start = parseDay(from);
  if (!start) {return null;}
  const end = parseDay(to);
  return { start, end: end && end > start ? end : addDays(start, 1), allDay: true };
};

export const toEntries = (data: CalendarData | undefined, { onlyUid, holidays = [] }: CalendarOptions = {}): CalendarEntry[] => {
  const entries: (CalendarEntry | null)[] = [
    ...holidays.map((holiday) => {
      const when = allDay(holiday.date);
      return when && { key: `holiday-${holiday.date}-${holiday.name}`, type: 'holiday' as const, title: holiday.name, ...when };
    }),
    ...(data?.tasks || [])
      .filter((task) => !onlyUid || task.assignedTo === onlyUid)
      .map((task) => {
        const when = allDay(task.dueDate);
        return when && {
          key: `task-${task.id}`,
          type: 'task' as const,
          title: task.title,
          detail: [taskKey(task), task.projectName, task.assignedToName].filter(Boolean).join(' · '),
          done: task.status === 'Done',
          taskId: task.id,
          ...when,
        };
      }),
    ...(data?.meetings || []).map((meeting) => ({
      key: `meeting-${meeting.id}`,
      type: 'meeting' as const,
      title: meeting.title,
      start: new Date(meeting.start),
      end: new Date(meeting.end),
      allDay: false,
      url: meeting.meetLink,
    })),
    ...(data?.google || []).map((event) => {
      const when = event.allDay
        ? allDay(event.start, event.end)
        : { start: new Date(event.start), end: new Date(event.end), allDay: false };
      return when && { key: `google-${event.id}`, type: 'google' as const, title: event.title, url: event.link, ...when };
    }),
  ];
  return entries
    .filter((entry): entry is CalendarEntry => entry !== null)
    .sort((a, b) => Number(b.allDay) - Number(a.allDay) || +a.start - +b.start);
};

export const entriesOn = (entries: CalendarEntry[], day: Date) =>
  entries.filter((entry) => entry.start < addDays(day, 1) && (entry.end > day || +entry.start === +day));
