import { useState } from 'react';
import { Plus, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { updateTask } from '@/api/tasks';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { auth } from '@/lib/firebase';
import { byOrder, flattenTasks, TaskItem, taskKey } from '@/lib/tasks';
import { cn } from '@/lib/utils';
import { IssueSync } from './IssueSync';
import { SuggestTasksDialog } from './SuggestTasksDialog';
import { STATUS_DOT, TaskBadges } from './TaskBadges';
import { TaskDialog } from './TaskDialog';

interface ProjectTasksProps {
  project: any;
  users: any[];
  onAddTask: (stepId?: string) => void;
  onChanged: () => void;
}

/** The tasks of one project, step by step. */
export const ProjectTasks = ({ project, users, onAddTask, onChanged }: ProjectTasksProps) => {
  const [openTask, setOpenTask] = useState<TaskItem | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const isOwner = (project.ownerUid || project.ownerId) === auth.currentUser?.uid;
  const tasks = flattenTasks([project]).sort(byOrder);

  const setDone = async (task: TaskItem, done: boolean) => {
    try {
      await updateTask(task, { status: done ? 'Done' : 'Ready' });
    } catch (error) {
      toast.error((error as Error).message);
    }
    onChanged();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" className="gap-1.5" onClick={() => onAddTask()}>
          <Plus className="h-4 w-4" /> New task
        </Button>
        <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setSuggesting(true)}>
          <Sparkles className="h-4 w-4" /> Suggest tasks with AI
        </Button>
      </div>
      {project.githubRepoName && project.githubRepoOwner && (
        <IssueSync project={project} isOwner={isOwner} onChanged={onChanged} />
      )}
      {project.steps.length === 0 && (
        <p className="text-sm text-muted-foreground">No tasks yet. Create the first one.</p>
      )}
      {project.steps.map((step: any, index: number) => {
        const stepId = step._id || step.id;
        const stepTasks = tasks.filter((task) => task.stepId === stepId);
        return (
          <section key={stepId} className="rounded-lg border border-border/20 bg-card/50 p-4">
            <div className="flex items-center gap-2">
              <Badge variant="outline">{index + 1}</Badge>
              <h3 className="font-semibold">{step.title}</h3>
              {step.type && <Badge variant="secondary">{step.type}</Badge>}
              <Button
                variant="ghost"
                size="icon"
                className="ml-auto h-7 w-7"
                aria-label={`Add a task to ${step.title}`}
                onClick={() => onAddTask(stepId)}
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
            {step.description && <p className="mt-1 text-sm text-muted-foreground">{step.description}</p>}
            {stepTasks.length === 0 ? (
              <p className="mt-3 text-sm italic text-muted-foreground">No tasks in this step.</p>
            ) : (
              <ul className="mt-3 divide-y divide-border/20">
                {stepTasks.map((task) => (
                  <li key={task.id} className="flex items-start gap-3 py-2.5">
                    <Checkbox
                      className="mt-0.5"
                      checked={task.status === 'Done'}
                      aria-label={`${task.title} done`}
                      onCheckedChange={(checked) => setDone(task, checked === true)}
                    />
                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpenTask(task)}>
                      <span className={cn('text-sm font-medium hover:underline', task.status === 'Done' && 'text-muted-foreground line-through')}>
                        {task.title}
                      </span>
                      <TaskBadges task={task} className="mt-1" />
                    </button>
                    <span className="flex shrink-0 flex-col items-end gap-1 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1.5">
                        <span className={cn('h-2 w-2 rounded-full', STATUS_DOT[task.status])} />
                        {task.status}
                      </span>
                      <span>{[taskKey(task), task.assignedToName].filter(Boolean).join(' · ')}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
      <SuggestTasksDialog open={suggesting} onOpenChange={setSuggesting} project={project} onCreated={onChanged} />
      <TaskDialog task={openTask} users={users} onClose={() => setOpenTask(null)} onChanged={onChanged} />
    </div>
  );
};
