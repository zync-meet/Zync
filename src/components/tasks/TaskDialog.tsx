import { useCallback, useEffect, useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { deleteTask, TaskChanges, updateTask } from '@/api/tasks';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useTaskUpdates } from '@/hooks/use-task-updates';
import { auth } from '@/lib/firebase';
import { hasOpenPullRequest, normalizeStatus, TASK_COLUMNS, TaskItem, taskKey, TaskStatus } from '@/lib/tasks';
import { EditableText } from './EditableText';
import { STATUS_DOT } from './TaskBadges';
import { TaskComments } from './TaskComments';
import { TaskFields } from './TaskFields';
import { TaskGitActivity } from './TaskGitActivity';
import { TaskSubtasks } from './TaskSubtasks';

interface TaskDialogProps {
  /** The task to show, or null when closed. */
  task: TaskItem | null;
  onClose: () => void;
  users?: any[];
  /** Called after a change made here has been saved. */
  onChanged?: () => void;
}

/** A task with everything on it. Each field is saved as soon as it is changed. */
export const TaskDialog = ({ task: openedTask, onClose, users = [], onChanged }: TaskDialogProps) => {
  const [task, setTask] = useState<TaskItem | null>(openedTask);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const currentUid = auth.currentUser?.uid;

  // Another task was opened. A refreshed copy of the same task is ignored: live updates are applied below.
  if (openedTask && openedTask.id !== task?.id) {setTask(openedTask);}
  useEffect(() => {
    if (!openedTask) {setTask(null);}
  }, [openedTask]);

  const projectId = openedTask?.projectId;
  const taskId = openedTask?.id;
  useTaskUpdates({
    userId: projectId ? currentUid : undefined,
    projectIds: useMemo(() => (projectId ? [projectId] : []), [projectId]),
    onTaskChange: (event, data) => {
      if (!taskId || data.taskId !== taskId) {return;}
      if (event === 'deleted') {
        if (data.actor !== currentUid) {toast.info('This task was deleted.');}
        onClose();
      } else if (event === 'updated' && data.task) {
        setTask((current) => current && { ...current, ...data.task, status: normalizeStatus(data.task.status) });
      }
    },
  });

  const save = useCallback(async (changes: TaskChanges) => {
    if (!task) {return;}
    setTask({ ...task, ...changes });
    try {
      await updateTask(task, changes);
      onChanged?.();
    } catch (error) {
      toast.error((error as Error).message);
      const before = Object.fromEntries(Object.keys(changes).map((field) => [field, task[field as keyof TaskItem]]));
      setTask((current) => current && { ...current, ...before });
    }
  }, [task, onChanged]);

  if (!task || !openedTask) {return null;}

  const isOwner = task.projectOwnerId === currentUid;
  const hasPullRequest = hasOpenPullRequest(task) || task.status === 'PR Raised';
  const nameOf = (uid?: string) => users.find((user) => user.uid === uid)?.displayName;
  const assigner = task.assignedTo && task.assignedBy && task.assignedBy !== task.assignedTo ? nameOf(task.assignedBy) : null;

  const remove = async () => {
    try {
      await deleteTask(task);
      toast.success('Task deleted');
      onChanged?.();
      onClose();
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  return (
    <>
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent
          className="max-h-[90vh] gap-5 overflow-y-auto sm:max-w-2xl"
          onOpenAutoFocus={(event) => {
            // To the window itself, not to the first of its many buttons.
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus();
          }}
          onEscapeKeyDown={(event) => {
            // The first Escape leaves the field (which saves it), the next one closes.
            const active = document.activeElement;
            if (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) {
              event.preventDefault();
              active.blur();
            }
          }}
        >
          <DialogHeader className="space-y-1 text-left">
            <DialogDescription className="pr-6 text-xs">
              {[taskKey(task), task.projectName, task.stepName].filter(Boolean).join(' · ')}
            </DialogDescription>
            <DialogTitle className="sr-only">{task.title}</DialogTitle>
            <EditableText
              singleLine
              label="Title"
              maxLength={200}
              value={task.title}
              className="-ml-2 text-lg font-semibold"
              onSave={(title) => save({ title })}
            />
          </DialogHeader>

          <div className="flex flex-wrap items-center gap-3">
            <Select value={task.status} onValueChange={(status) => save({ status: status as TaskStatus })}>
              <SelectTrigger className="h-9 w-[160px]" aria-label="Status"><SelectValue /></SelectTrigger>
              <SelectContent>
                {TASK_COLUMNS.filter((status) => status !== 'PR Raised' || hasPullRequest).map((status) => (
                  <SelectItem key={status} value={status}>
                    <span className="flex items-center gap-2">
                      <span className={`h-2 w-2 rounded-full ${STATUS_DOT[status]}`} />
                      {status}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {assigner && <span className="text-xs text-muted-foreground">Assigned by {assigner}</span>}
          </div>

          <EditableText
            label="Description"
            placeholder="Add a description"
            maxLength={10000}
            value={task.description || ''}
            className="-mx-2 w-[calc(100%+1rem)] text-sm"
            onSave={(description) => save({ description: description || null })}
          />

          <TaskFields projectId={task.projectId} value={task} assigneeName={task.assignedToName} onChange={save} />

          <TaskSubtasks
            task={task}
            onChange={(subtasks) => setTask((current) => current && { ...current, subtasks })}
          />
          {task.githubRepoName && task.githubRepoOwner && <TaskGitActivity task={task} isOwner={isOwner} />}
          <TaskComments task={task} currentUid={currentUid} />

          {isOwner && (
            <div className="border-t border-border pt-4">
              <Button variant="ghost" size="sm" className="gap-2 text-destructive hover:text-destructive" onClick={() => setConfirmDelete(true)}>
                <Trash2 className="h-4 w-4" /> Delete task
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this task?</AlertDialogTitle>
            <AlertDialogDescription>
              “{task.title}” will be removed for everyone, with its comments and subtasks
              {task.githubBranchName && task.githubRepoName ? ', and its branch on GitHub will be deleted' : ''}.
              {task.githubIssueNumber ? ` Issue #${task.githubIssueNumber} stays on GitHub.` : ''} This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={remove}>
              Delete task
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};
