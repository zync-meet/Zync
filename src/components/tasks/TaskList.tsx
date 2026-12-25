import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Terminal } from 'lucide-react';
import { PersonAvatar } from '@/components/chat/PersonAvatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { GitCommandsDrawer } from '@/components/views/GitCommandsDrawer';
import { TaskItem, taskKey } from '@/lib/tasks';
import { cn } from '@/lib/utils';
import { STATUS_DOT, TaskBadges } from './TaskBadges';
import { TaskDialog } from './TaskDialog';

interface TaskListProps {
  tasks: TaskItem[];
  users: any[];
  /** Shows who does each task. */
  withPerson?: boolean;
  onChanged: () => unknown;
}

const isDone = (task: TaskItem) => Number(task.status === 'Done');

/** Tasks under the name of their project. Finished ones come last. */
export const TaskList = ({ tasks, users, withPerson, onChanged }: TaskListProps) => {
  const [openTask, setOpenTask] = useState<TaskItem | null>(null);
  const [gitTask, setGitTask] = useState<TaskItem | null>(null);
  const groups = new Map<string, TaskItem[]>();
  for (const task of [...tasks].sort((a, b) => isDone(a) - isDone(b))) {
    groups.set(task.projectId, [...(groups.get(task.projectId) || []), task]);
  }
  return (
    <div className="space-y-8">
      {[...groups].map(([projectId, items]) => (
        <section key={projectId} aria-label={items[0].projectName}>
          <h3 className="mb-3 flex items-center gap-2 font-medium">
            <Link to={`/dashboard/workspace/project/${projectId}`} className="min-w-0 truncate hover:underline">{items[0].projectName}</Link>
            <Badge variant="secondary">{items.length}</Badge>
          </h3>
          <ul className="space-y-2">
            {items.map((task) => {
              const person = users.find((user) => user.uid === task.assignedTo);
              const name = person?.displayName || task.assignedToName;
              return (
                <li key={task.id} className="flex items-start gap-3 rounded-xl border border-border/20 bg-card/50 p-3 md:p-4">
                  <span className={cn('mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full', STATUS_DOT[task.status])} />
                  <div className="min-w-0 flex-1">
                    <button type="button" onClick={() => setOpenTask(task)} className={cn('break-words text-left text-sm font-medium hover:underline', isDone(task) && 'text-muted-foreground line-through')}>
                      {task.title}
                    </button>
                    <p className="mt-0.5 text-xs text-muted-foreground">{[taskKey(task), task.stepName, task.status].filter(Boolean).join(' · ')}</p>
                    <TaskBadges task={task} className="mt-1.5" />
                    {withPerson && name && (
                      <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                        <PersonAvatar name={name} photoURL={person?.photoURL} className="h-5 w-5 text-[9px]" /> {name}
                      </p>
                    )}
                  </div>
                  {task.githubRepoName && !isDone(task) && (
                    <Button size="sm" variant="ghost" className="shrink-0 gap-2 text-xs" onClick={() => setGitTask(task)}>
                      <Terminal className="h-3.5 w-3.5" /> <span className="sr-only md:not-sr-only">Git commands</span>
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <TaskDialog task={openTask} users={users} onClose={() => setOpenTask(null)} onChanged={onChanged} />
      <GitCommandsDrawer open={!!gitTask} onOpenChange={(open) => !open && setGitTask(null)} task={gitTask} />
    </div>
  );
};

/** Tasks that this person gave to somebody else. */
export const givenBy = (uid: string | undefined, tasks: TaskItem[]) =>
  tasks.filter((task) => task.assignedTo && task.assignedTo !== uid && [task.createdBy, task.assignedBy].includes(uid));
