import { CalendarDays, CheckSquare, ChevronDown, ChevronUp, ChevronsUp, Equal, MessageSquare } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatDueDate, isOverdue, TaskItem, TaskPriority, TaskStatus } from '@/lib/tasks';

const PRIORITY_STYLE: Record<TaskPriority, { icon: typeof ChevronUp; className: string }> = {
  Low: { icon: ChevronDown, className: 'text-sky-700 dark:text-sky-400' },
  Medium: { icon: Equal, className: 'text-amber-700 dark:text-amber-400' },
  High: { icon: ChevronUp, className: 'text-orange-700 dark:text-orange-400' },
  Urgent: { icon: ChevronsUp, className: 'text-destructive' },
};

export const STATUS_DOT: Record<TaskStatus, string> = {
  Ready: 'bg-muted-foreground',
  Active: 'bg-sky-500',
  'In Progress': 'bg-amber-500',
  Done: 'bg-emerald-500',
  'PR Raised': 'bg-purple-500',
};

export const PriorityBadge = ({ priority }: { priority?: TaskPriority | null }) => {
  if (!priority) {return null;}
  const { icon: Icon, className } = PRIORITY_STYLE[priority];
  return (
    <span className={cn('inline-flex items-center gap-0.5 text-[11px] font-medium', className)}>
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {priority}
    </span>
  );
};

/** Due day, priority, labels, subtasks and comments. Shows only what the task has. */
export const TaskBadges = ({ task, className }: { task: TaskItem; className?: string }) => {
  const due = formatDueDate(task.dueDate);
  const overdue = isOverdue(task);
  const subtasks = task.subtasks || [];
  const labels = task.labels || [];
  if (!due && !task.priority && labels.length === 0 && subtasks.length === 0 && !task.commentCount) {return null;}

  return (
    <div className={cn('flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-muted-foreground', className)}>
      <PriorityBadge priority={task.priority} />
      {due && (
        <span
          className={cn('inline-flex items-center gap-1', overdue && 'font-medium text-destructive')}
          title={overdue ? 'Overdue' : 'Due date'}
        >
          <CalendarDays className="h-3 w-3" aria-hidden />
          <span className="sr-only">{overdue ? 'Overdue:' : 'Due:'}</span>
          {due}
        </span>
      )}
      {subtasks.length > 0 && (
        <span className="inline-flex items-center gap-1" title="Subtasks done">
          <CheckSquare className="h-3 w-3" aria-hidden />
          {subtasks.filter((subtask) => subtask.done).length}/{subtasks.length}
        </span>
      )}
      {Boolean(task.commentCount) && (
        <span className="inline-flex items-center gap-1" title="Comments">
          <MessageSquare className="h-3 w-3" aria-hidden />
          {task.commentCount}
        </span>
      )}
      {labels.map((label) => (
        <span key={label} className="max-w-[120px] truncate rounded-full bg-secondary px-1.5 py-px text-[10px] text-foreground/80">
          {label}
        </span>
      ))}
    </div>
  );
};
