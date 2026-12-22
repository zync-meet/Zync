import { useState } from 'react';
import { addWeeks, eachDayOfInterval, endOfWeek, format, isSameDay, isToday, startOfDay, startOfWeek } from 'date-fns';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { ENTRY_TYPES } from '@/components/calendar/entry-styles';
import { EntryDialog } from '@/components/calendar/EntryDialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useCalendar } from '@/hooks/use-calendar';
import { CalendarEntry, entriesOn } from '@/lib/calendar-entries';
import { cn } from '@/lib/utils';

const MobileCalendar = ({ currentUser }: { currentUser: any }) => {
  const [day, setDay] = useState(() => startOfDay(new Date()));
  const [opened, setOpened] = useState<CalendarEntry | null>(null);
  const [, setParams] = useSearchParams();
  const from = startOfWeek(day);
  const to = endOfWeek(day);
  const { entries, onlyMine, setOnlyMine, isLoading, isError, googleFailed, reload } = useCalendar(currentUser?.uid, from, to);
  const today = entriesOn(entries, day);

  const open = (entry: CalendarEntry) => {
    if (entry.taskId) {
      setParams((current) => {
        current.set('task', entry.taskId!);
        return current;
      });
    } else if (entry.type !== 'holiday') {
      setOpened(entry);
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="shrink-0 space-y-3 border-b border-border/10 px-4 py-3">
        <div className="flex items-center gap-1">
          <h2 className="flex-1 font-semibold">{format(day, 'MMMM yyyy')}</h2>
          <Button variant="ghost" size="icon" aria-label="Previous week" onClick={() => setDay(addWeeks(day, -1))}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button variant="outline" size="sm" onClick={() => setDay(startOfDay(new Date()))}>Today</Button>
          <Button variant="ghost" size="icon" aria-label="Next week" onClick={() => setDay(addWeeks(day, 1))}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        <div className="grid grid-cols-7 gap-1">
          {eachDayOfInterval({ start: from, end: to }).map((date) => {
            const count = entriesOn(entries, date).length;
            return (
              <button
                key={+date}
                type="button"
                onClick={() => setDay(date)}
                aria-pressed={isSameDay(date, day)}
                aria-label={`${format(date, 'EEEE d MMMM')}, ${count} ${count === 1 ? 'item' : 'items'}`}
                className={cn(
                  'flex flex-col items-center rounded-xl py-2',
                  isSameDay(date, day) ? 'bg-foreground text-background' : isToday(date) && 'bg-muted'
                )}
              >
                <span className="text-[11px] opacity-70">{format(date, 'EEE')}</span>
                <span className="font-semibold">{format(date, 'd')}</span>
                <span className={cn('mt-1 h-1.5 w-1.5 rounded-full', count > 0 && 'bg-current')} />
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <Switch id="mobile-only-mine" checked={onlyMine} onCheckedChange={setOnlyMine} />
          <Label htmlFor="mobile-only-mine">Only my tasks</Label>
        </div>
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto px-4 py-4">
        {googleFailed && <p role="status" className="text-xs text-muted-foreground">Google Calendar could not be read just now.</p>}
        {isLoading ? (
          <Loader2 className="mx-auto my-12 h-5 w-5 animate-spin text-muted-foreground" aria-label="Loading" />
        ) : isError ? (
          <p role="alert" className="py-12 text-center text-sm text-muted-foreground">
            Could not load your calendar. <button type="button" className="underline" onClick={() => reload()}>Try again</button>
          </p>
        ) : today.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">Nothing on {format(day, 'EEEE d MMMM')}.</p>
        ) : (
          today.map((entry) => (
            <button
              key={entry.key}
              type="button"
              onClick={() => open(entry)}
              disabled={entry.type === 'holiday'}
              className="flex w-full items-stretch gap-3 rounded-xl border border-border/20 bg-card/50 p-3 text-left"
            >
              <span className="w-1 shrink-0 rounded-full" style={{ backgroundColor: ENTRY_TYPES[entry.type].color }} />
              <span className="min-w-0 flex-1">
                <span className={cn('block break-words text-sm font-medium', entry.done && 'text-muted-foreground line-through')}>{entry.title}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {entry.allDay ? entry.detail || 'All day' : `${format(entry.start, 'p')} – ${format(entry.end, 'p')}`}
                </span>
              </span>
            </button>
          ))
        )}
      </div>
      <EntryDialog entry={opened} onClose={() => setOpened(null)} />
    </div>
  );
};

export default MobileCalendar;
