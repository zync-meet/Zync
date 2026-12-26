import { useCallback, useEffect, useState } from 'react';
import { Calendar, dateFnsLocalizer, View, Views } from 'react-big-calendar';
import { addDays, endOfMonth, endOfWeek, format, getDay, parse, startOfMonth, startOfWeek } from 'date-fns';
import { enUS } from 'date-fns/locale';
import { useSearchParams } from 'react-router-dom';
import 'react-big-calendar/lib/css/react-big-calendar.css';
import './CalendarView.css';
import { Country, fetchCountries } from '@/api/calendar';
import { ENTRY_TYPES } from '@/components/calendar/entry-styles';
import { EntryDialog } from '@/components/calendar/EntryDialog';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useCalendar } from '@/hooks/use-calendar';
import type { CalendarEntry } from '@/lib/calendar-entries';

const localizer = dateFnsLocalizer({ format, parse, startOfWeek, getDay, locales: { 'en-US': enUS } });

/** A real button, so that the keyboard can open an entry. The calendar itself listens to the click. */
const Entry = ({ event }: { event: CalendarEntry }) => (
  <button type="button" className="block min-h-6 w-full truncate text-left">{event.title}</button>
);
const COMPONENTS = {
  event: Entry,
  // A month is a table for screen readers, and its rows may only have cells.
  month: { event: (props: { event: CalendarEntry }) => <div role="cell"><Entry {...props} /></div> },
};

/** Where the day and the week start to show. */
const MORNING = new Date(1970, 0, 1, 8);

/** The days a view can show. The agenda lists 30 days from the chosen one. */
const rangeOf = (date: Date, view: View): [Date, Date] => {
  if (view === Views.AGENDA) {return [date, addDays(date, 31)];}
  return [startOfWeek(startOfMonth(date)), endOfWeek(endOfMonth(date))];
};

const CalendarView = ({ currentUser }: { currentUser: any }) => {
  const [date, setDate] = useState(() => new Date());
  const [view, setView] = useState<View>(Views.MONTH);
  const [from, to] = rangeOf(date, view);
  const calendar = useCalendar(currentUser?.uid, from, to);
  const [countries, setCountries] = useState<Country[]>([]);
  const [opened, setOpened] = useState<CalendarEntry | null>(null);
  const [, setParams] = useSearchParams();

  useEffect(() => {
    fetchCountries()
      .then((list) => setCountries([...list].sort((a, b) => a.name.localeCompare(b.name))))
      .catch(() => {});
  }, []);

  const open = useCallback((entry: CalendarEntry) => {
    if (entry.taskId) {
      setParams((current) => {
        current.set('task', entry.taskId!);
        return current;
      });
    } else if (entry.type !== 'holiday') {
      setOpened(entry);
    }
  }, [setParams]);

  return (
    <div className="mx-auto flex h-full w-full max-w-7xl flex-col gap-4 p-6 md:p-8">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <ul className="flex flex-wrap gap-4 text-sm text-muted-foreground">
          {Object.values(ENTRY_TYPES).map(({ label, color }) => (
            <li key={label} className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: color }} /> {label}
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-2 lg:ml-auto">
          <Switch id="only-mine" checked={calendar.onlyMine} onCheckedChange={calendar.setOnlyMine} />
          <Label htmlFor="only-mine">Only my tasks</Label>
        </div>
        {countries.length > 0 && (
          <Select value={calendar.country} onValueChange={calendar.setCountry}>
            <SelectTrigger className="w-[200px]" aria-label="Holidays of"><SelectValue /></SelectTrigger>
            <SelectContent>
              {countries.map((country) => (
                <SelectItem key={country.countryCode} value={country.countryCode}>{country.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      {calendar.isError && (
        <p role="alert" className="text-sm text-destructive">
          Could not load your tasks and meetings. <button type="button" className="underline" onClick={() => calendar.reload()}>Try again</button>
        </p>
      )}
      {calendar.googleFailed && (
        <p role="status" className="text-sm text-muted-foreground">
          Google Calendar could not be read just now, so its events may be missing.
        </p>
      )}
      <Card className="flex-1 overflow-hidden rounded-2xl border border-border bg-card/50 p-4">
        <Calendar<CalendarEntry>
          localizer={localizer}
          events={calendar.entries}
          date={date}
          onNavigate={setDate}
          view={view}
          onView={setView}
          views={[Views.MONTH, Views.WEEK, Views.DAY, Views.AGENDA]}
          tooltipAccessor={(entry) => [entry.title, entry.detail].filter(Boolean).join('\n')}
          onSelectEvent={open}
          components={COMPONENTS}
          scrollToTime={MORNING}
          popup
          style={{ height: '100%', minHeight: '500px' }}
          eventPropGetter={(entry) => ({
            className: entry.done ? 'line-through' : undefined,
            style: {
              backgroundColor: ENTRY_TYPES[entry.type].color,
              borderRadius: '4px',
              border: '0',
              color: 'white',
              opacity: entry.done ? 0.65 : 1,
            },
          })}
        />
      </Card>
      <EntryDialog entry={opened} onClose={() => setOpened(null)} />
    </div>
  );
};

export default CalendarView;
