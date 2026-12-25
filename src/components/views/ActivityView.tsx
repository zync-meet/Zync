import { useState } from 'react';
import { formatDistanceToNow, subDays } from 'date-fns';
import { toast } from 'sonner';
import { ActiveTimeChart } from '@/components/activity/ActiveTimeChart';
import { PersonAvatar } from '@/components/chat/PersonAvatar';
import { LoadFailed } from '@/components/LoadFailed';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useConfirm } from '@/hooks/use-confirm';
import { type ActivityData, type ActivityPerson, useActivity } from '@/hooks/useActivity';
import { useProjects } from '@/hooks/useProjects';
import { apiRequest } from '@/lib/api-request';
import { formatDuration } from '@/lib/duration';
import { flattenTasks, isOverdue, type TaskItem, toDay } from '@/lib/tasks';
import { ViewLoading } from '@/loading/ViewLoading';

const CHART_DAYS = 14;
const EVENTS_AT_FIRST = 10;
const lastDays = (count: number) => Array.from({ length: count }, (_, index) => toDay(subDays(new Date(), count - 1 - index)));
const timeOn = (person: ActivityPerson, days: string[]) => days.reduce((sum, day) => sum + (person.days[day] || 0), 0);

const tasksOf = (tasks: TaskItem[], uid: string) => {
  const own = tasks.filter((task) => task.assignedTo === uid);
  const open = own.filter((task) => task.status !== 'Done');
  return { done: own.length - open.length, open: open.length, late: open.filter((task) => isOverdue(task)).length };
};

/** Time in Zync and tasks: your own, and those of the teams you look after. On a computer and on a phone. */
const ActivityView = ({ uid, sample }: {
  uid: string;
  /** Made-up activity for the front page. */
  sample?: ActivityData & { tasks: TaskItem[] };
}) => {
  const { confirm } = useConfirm();
  const activity = useActivity(sample ? undefined : uid);
  const projects = useProjects();
  const [chosen, setChosen] = useState(uid);
  const [showAll, setShowAll] = useState(false);
  const data = sample || activity.data;

  if (!sample && activity.isPending) {return <ViewLoading />;}
  if (!data) {return <LoadFailed error={activity.error} busy={activity.isFetching} onRetry={activity.refetch} />;}

  const { people, events } = data;
  const person = people.find((one) => one.uid === chosen) || people[0];
  const isYou = person.uid === uid;
  const nameOf = (one: ActivityPerson) => (one.uid === uid ? 'You' : one.name);
  const tasks = sample?.tasks || (projects.data && flattenTasks(projects.data));
  const counts = tasks && tasksOf(tasks, person.uid);
  const week = lastDays(7);
  const news = events.filter((event) => event.uid === person.uid);

  const clear = async () => {
    const sure = await confirm({
      title: 'Delete my activity',
      description: 'Your active time and the list below are deleted for you and for the people who look after your teams. Your tasks stay.',
      checkboxLabel: 'Yes, delete my activity',
    });
    if (!sure) {return;}
    try {
      await apiRequest('/api/sessions', { method: 'DELETE' });
      toast.success('Your activity was deleted.');
      activity.refetch();
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  const tiles = [
    { label: 'Active today', value: formatDuration(timeOn(person, week.slice(-1))) },
    { label: 'Active in the last 7 days', value: formatDuration(timeOn(person, week)) },
    { label: 'Open tasks', value: counts ? String(counts.open) : '–', note: counts?.late ? `${counts.late} late` : undefined },
    { label: 'Finished tasks', value: counts ? String(counts.done) : '–' },
  ];

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl space-y-8 p-4 md:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="max-w-lg text-sm text-muted-foreground">
            {people.length > 1 ? 'Time in Zync and tasks, for you and the teams you look after.' : 'Your time in Zync and your tasks.'} The owner and the admins of a team can see this.
          </p>
          {people.length > 1 && (
            <Select value={person.uid} onValueChange={(value) => !sample && setChosen(value)}>
              <SelectTrigger className="w-full sm:w-56" aria-label="Person"><SelectValue /></SelectTrigger>
              <SelectContent>{people.map((one) => <SelectItem key={one.uid} value={one.uid}>{nameOf(one)}</SelectItem>)}</SelectContent>
            </Select>
          )}
        </div>

        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {tiles.map(({ label, value, note }) => (
            <div key={label} className="flex flex-col justify-between rounded-xl border border-border/20 bg-card/50 p-4">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="mt-2 text-2xl font-semibold">{value}{note && <span className="ml-2 text-sm font-normal text-destructive">{note}</span>}</dd>
            </div>
          ))}
        </dl>

        <section className="space-y-4" aria-label="Active time">
          <h2 className="font-semibold">Active time, last {CHART_DAYS} days</h2>
          <ActiveTimeChart days={lastDays(CHART_DAYS).map((day) => ({ day, seconds: person.days[day] || 0 }))} />
        </section>

        {people.length > 1 && (
          <section className="space-y-3" aria-label="Team">
            <h2 className="font-semibold">Your teams</h2>
            <div className="overflow-x-auto rounded-xl border border-border/20 bg-card/50">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr>{['Person', '7 days', 'Open', 'Late', 'Finished'].map((title, index) => <th key={title} scope="col" className={index ? 'px-3 py-2 text-right font-medium' : 'px-4 py-2 font-medium'}>{title}</th>)}</tr>
                </thead>
                <tbody>
                  {people.map((one) => {
                    const own = tasks && tasksOf(tasks, one.uid);
                    return (
                      <tr key={one.uid} className="border-t border-border/20">
                        <th scope="row" className="px-4 py-2 font-medium">
                          <span className="flex min-w-0 items-center gap-2">
                            <PersonAvatar name={one.name} photoURL={one.photoURL} className="hidden h-7 w-7 sm:flex" />
                            <span className="break-words">{nameOf(one)}</span>
                          </span>
                        </th>
                        {[formatDuration(timeOn(one, week)), own?.open ?? '–', own?.late ?? '–', own?.done ?? '–'].map((value, index) => (
                          <td key={index} className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{value}</td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-muted-foreground">Tasks are counted in the projects that you are in.</p>
          </section>
        )}

        <section className="space-y-3" aria-label="What happened">
          <h2 className="font-semibold">What happened</h2>
          {news.length ? (
            <ul className="divide-y divide-border/20 rounded-xl border border-border/20 bg-card/50">
              {(showAll ? news : news.slice(0, EVENTS_AT_FIRST)).map((event) => (
                <li key={event.id} className="flex items-baseline justify-between gap-4 px-4 py-3 text-sm">
                  <span className="min-w-0">
                    <span className="block break-words font-medium">{event.title}</span>
                    <span className="block text-muted-foreground">{[event.project, event.actorName && `from ${event.actorName}`].filter(Boolean).join(' · ')}</span>
                  </span>
                  <time dateTime={event.at} className="shrink-0 text-xs text-muted-foreground">{formatDistanceToNow(new Date(event.at), { addSuffix: true })}</time>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nothing yet. Tasks that {isYou ? 'you get or finish' : `${person.name} gets or finishes`} show up here.</p>
          )}
          {news.length > EVENTS_AT_FIRST && !showAll && <Button variant="ghost" size="sm" onClick={() => setShowAll(true)}>Show all {news.length}</Button>}
        </section>

        {isYou && !sample && <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={clear}>Delete my activity</Button>}
      </div>
    </div>
  );
};

export default ActivityView;
