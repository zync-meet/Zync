import type { CalendarEntry } from '@/lib/calendar-entries';

/** Dark enough for white text on each. */
export const ENTRY_TYPES: Record<CalendarEntry['type'], { label: string; color: string }> = {
  task: { label: 'Tasks', color: '#1d4ed8' },
  meeting: { label: 'Meetings', color: '#047857' },
  google: { label: 'Google Calendar', color: '#6d28d9' },
  holiday: { label: 'Holidays', color: '#be123c' },
};
