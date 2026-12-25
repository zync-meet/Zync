import { format } from 'date-fns';
import { formatDuration } from '@/lib/duration';
import { parseDay } from '@/lib/tasks';

const HOUR = 60 * 60;

/** One bar for each day. Pointing at a day, or moving to it with Tab, shows its time. */
export const ActiveTimeChart = ({ days }: { days: { day: string; seconds: number }[] }) => {
  const top = Math.max(1, Math.ceil(Math.max(...days.map(({ seconds }) => seconds)) / HOUR));
  const label = (day: string) => format(parseDay(day)!, 'EEE d MMM');
  return (
    <figure className="flex gap-3">
      <div aria-hidden="true" className="flex h-40 flex-col justify-between text-right text-xs tabular-nums text-muted-foreground">
        <span>{top}h</span>
        <span>0</span>
      </div>
      <div className="min-w-0 flex-1">
        <ul className="flex h-40 border-b border-border/50">
          {days.map(({ day, seconds }, index) => (
            <li key={day} tabIndex={0} aria-label={`${label(day)}: ${formatDuration(seconds)}`} className="group relative flex h-full flex-1 items-end justify-center outline-none hover:bg-secondary/40 focus-visible:bg-secondary/40">
              <span aria-hidden="true" className="w-3/5 max-w-6 rounded-t bg-blue-500" style={{ height: `${(seconds / (top * HOUR)) * 100}%`, minHeight: seconds ? 2 : 0 }} />
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute top-0 z-10 hidden whitespace-nowrap rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow group-hover:block group-focus-visible:block ${index < days.length / 2 ? 'left-0' : 'right-0'}`}
              >
                <strong>{formatDuration(seconds)}</strong> · {label(day)}
              </span>
            </li>
          ))}
        </ul>
        <div aria-hidden="true" className="mt-1.5 flex justify-between text-xs text-muted-foreground">
          <span>{label(days[0].day)}</span>
          <span>Today</span>
        </div>
      </div>
    </figure>
  );
};
