import { Link } from 'react-router-dom';
import { CalendarDays, CheckSquare, FolderKanban, Plus, type LucideIcon } from 'lucide-react';
import type { User } from 'firebase/auth';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useMe } from '@/hooks/useMe';
import { useMeetings } from '@/hooks/use-meetings';
import { useProjects } from '@/hooks/useProjects';
import { flattenTasks, formatDueDate, isOverdue, type TaskItem } from '@/lib/tasks';
import { formatMeetingTime } from '@/lib/meetings';
import { cn } from '@/lib/utils';

const SHOWN = 5;

/** What is due first comes first; tasks without a day come last. */
const bySoonest = (a: TaskItem, b: TaskItem) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999');

const greeting = (hour = new Date().getHours()) => (hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening');

interface SectionProps {
  icon: LucideIcon;
  title: string;
  all: string;
  loading: boolean;
  failed: boolean;
  retry: () => void;
  empty: React.ReactNode;
  children: React.ReactNode[];
}

const Section = ({ icon: Icon, title, all, loading, failed, retry, empty, children }: SectionProps) => (
  <Card className="glass-card min-w-0">
    <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
      <CardTitle className="flex items-center gap-2 text-base"><Icon className="h-4 w-4" />{title}</CardTitle>
      <Link to={all} className="text-xs text-muted-foreground hover:text-foreground hover:underline">See all</Link>
    </CardHeader>
    <CardContent className="space-y-1">
      {children.length ? children : (
        <div className="py-4 text-center text-sm text-muted-foreground">
          {loading ? 'Loading...' : failed ? <>Could not load this. <button type="button" className="underline" onClick={retry}>Try again</button></> : empty}
        </div>
      )}
    </CardContent>
  </Card>
);

const ROW = 'flex items-center justify-between gap-3 rounded-lg p-2 text-sm hover:bg-muted/50';

/** The first thing people see: what waits for them today. */
export const MyDay = ({ currentUser }: { currentUser: User }) => {
  const { data: me } = useMe();
  const { data: projects = [], isLoading, isError, refetch } = useProjects();
  const { meetings, isLoading: meetingsLoading, error: meetingsFailed, reload } = useMeetings(currentUser.uid);

  const name = (me?.displayName || currentUser.displayName || '').split(' ')[0];
  const mine = flattenTasks(projects).filter((task) => task.assignedTo === currentUser.uid && task.status !== 'Done').sort(bySoonest);
  const coming = meetings.filter(({ status }) => status === 'scheduled' || status === 'live');
  const late = mine.filter((task) => isOverdue(task)).length;

  return (
    <section className="space-y-4" aria-label="My day">
      <div>
        <h1 className="text-2xl font-bold break-words">{greeting()}{name && `, ${name}`}</h1>
        <p className="text-sm text-muted-foreground">
          {isLoading ? 'Looking what is new...' : isError && !projects.length ? 'Your projects could not be loaded.' : `${mine.length} open ${mine.length === 1 ? 'task' : 'tasks'} for you${late ? `, ${late} late` : ''}.`}
        </p>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Section icon={CheckSquare} title="My tasks" all="/dashboard/tasks" loading={isLoading} failed={isError} retry={refetch} empty="No open tasks for you.">
          {mine.slice(0, SHOWN).map((task) => (
            <Link key={task.id} to={`/dashboard/tasks?task=${task.id}`} className={ROW}>
              <span className="min-w-0"><span className="block truncate font-medium">{task.title}</span><span className="block truncate text-xs text-muted-foreground">{task.projectName}</span></span>
              {task.dueDate && <span className={cn('shrink-0 text-xs text-muted-foreground', isOverdue(task) && 'font-medium text-destructive')}>{formatDueDate(task.dueDate)}</span>}
            </Link>
          ))}
        </Section>
        <Section icon={CalendarDays} title="Meetings" all="/dashboard/meet" loading={meetingsLoading} failed={!!meetingsFailed} retry={reload} empty="No meetings planned.">
          {coming.slice(0, SHOWN).map((meeting) => (
            <div key={meeting.id} className={ROW}>
              <span className="min-w-0"><span className="block truncate font-medium">{meeting.title}</span><span className="block text-xs text-muted-foreground">{formatMeetingTime(meeting.startTime, meeting.endTime)}</span></span>
              {meeting.meetLink && <Button asChild size="sm" variant="outline" className="h-7 shrink-0"><a href={meeting.meetLink} target="_blank" rel="noopener noreferrer">Join</a></Button>}
            </div>
          ))}
        </Section>
        <Section
          icon={FolderKanban} title="Projects" all="/dashboard/workspace" loading={isLoading} failed={isError} retry={refetch}
          empty={<><p className="mb-3">No projects yet.</p><Button asChild size="sm"><Link to="/dashboard/workspace?action=create_project"><Plus className="mr-1 h-4 w-4" />Create a project</Link></Button></>}
        >
          {projects.slice(0, SHOWN).map((project) => {
            const tasks = flattenTasks([project]);
            const done = tasks.filter(({ status }) => status === 'Done').length;
            const id = project.id || project._id;
            return (
              <Link key={id} to={`/dashboard/workspace/project/${id}`} className={ROW}>
                <span className="min-w-0 truncate font-medium">{project.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{done} of {tasks.length} done</span>
              </Link>
            );
          })}
        </Section>
      </div>
    </section>
  );
};
