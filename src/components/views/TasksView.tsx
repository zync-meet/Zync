import { useState } from 'react';
import { Plus } from 'lucide-react';
import { LoadFailed } from '@/components/LoadFailed';
import { NewTaskDialog } from '@/components/tasks/NewTaskDialog';
import { NoTasks } from '@/components/tasks/NoTasks';
import { givenBy, TaskList } from '@/components/tasks/TaskList';
import { Button } from '@/components/ui/button';
import { useTasks } from '@/hooks/use-tasks';
import { ViewLoading } from '@/loading/ViewLoading';

interface TasksViewProps {
  currentUser: any;
  users?: any[];
  /** Shows the tasks this person gave to others instead of their own. */
  given?: boolean;
}

const TasksView = ({ currentUser, users = [], given }: TasksViewProps) => {
  const uid = currentUser?.uid;
  const { projects, tasks: all, loading, error, busy, reload } = useTasks(uid);
  const [adding, setAdding] = useState(false);
  if (loading) {return <ViewLoading />;}
  if (error) {return <LoadFailed error={error} busy={busy} onRetry={reload} />;}

  const tasks = given ? givenBy(uid, all) : all.filter((task) => task.assignedTo === uid);
  const open = tasks.filter((task) => task.status !== 'Done').length;
  return (
    <div className="h-full overflow-y-auto p-6 md:p-8">
      <div className="mx-auto w-full max-w-5xl space-y-6">
        <div className="flex items-center justify-between gap-4">
          <p className="text-sm text-muted-foreground">
            {given ? 'Tasks you gave to others.' : 'Your tasks in all projects.'}
            {tasks.length > 0 && ` ${open} open, ${tasks.length - open} done.`}
          </p>
          {projects.length > 0 && <Button size="sm" className="gap-1.5" onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> New task</Button>}
        </div>
        {tasks.length > 0 ? (
          <TaskList tasks={tasks} users={users} withPerson={given} onChanged={reload} />
        ) : (
          <NoTasks
            hasProjects={projects.length > 0}
            title={given ? 'You gave no tasks to others' : 'You have no tasks'}
            hint={given ? 'Choose a person in a task, and it appears here.' : 'Create one, or wait until somebody gives you one.'}
          />
        )}
      </div>
      <NewTaskDialog open={adding} onOpenChange={setAdding} projects={projects} assignedTo={given ? null : uid} onCreated={reload} />
    </div>
  );
};

export default TasksView;
