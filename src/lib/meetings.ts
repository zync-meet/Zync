import { format, isToday, isTomorrow } from 'date-fns';

const MINUTE_MS = 60 * 1000;

export const formatMeetingDay = (date: Date) => {
  if (isToday(date)) {return 'Today';}
  if (isTomorrow(date)) {return 'Tomorrow';}
  return format(date, date.getFullYear() === new Date().getFullYear() ? 'EEE d MMM' : 'EEE d MMM yyyy');
};

/** "Today, 3:00 PM – 3:30 PM" on the reader's own clock. */
export const formatMeetingTime = (startTime: string, endTime?: string | null) => {
  const start = new Date(startTime);
  const end = endTime ? new Date(endTime) : null;
  return `${formatMeetingDay(start)}, ${format(start, 'p')}${end ? ` – ${format(end, 'p')}` : ''}`;
};

/** The next half hour, as a start time to suggest. */
export const nextHalfHour = (now = new Date()) => new Date(Math.floor(+now / (30 * MINUTE_MS) + 1) * 30 * MINUTE_MS);

/** Reads the form's local day and time. Null when a part is missing or invalid. */
export const meetingTimes = (day: string, time: string, minutes: number) => {
  const start = new Date(`${day}T${time}`);
  if (!day || !time || Number.isNaN(+start)) {return null;}
  return { startTime: start.toISOString(), endTime: new Date(+start + minutes * MINUTE_MS).toISOString() };
};
