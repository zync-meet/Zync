/**
 * Shared rules for showing tasks: columns, priorities, due days and positions.
 * The server has the same lists in backend/utils/taskFields.js.
 */
import { format, isToday, isTomorrow, isYesterday, startOfDay } from 'date-fns';

export const TASK_COLUMNS = ['Ready', 'Active', 'In Progress', 'Done', 'PR Raised'] as const;
export type TaskStatus = (typeof TASK_COLUMNS)[number];

export const TASK_PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export interface Subtask {
  _id: string;
  title: string;
  done: boolean;
}

export interface TaskItem {
  id: string;
  _id: string;
  number?: number;
  title: string;
  description?: string | null;
  status: TaskStatus;
  priority?: TaskPriority | null;
  /** A calendar day, 'YYYY-MM-DD', without a time or a time zone. */
  dueDate?: string | null;
  labels?: string[];
  order?: number;
  subtasks?: Subtask[];
  commentCount?: number;
  assignedTo?: string | null;
  assignedToName?: string | null;
  assignedBy?: string;
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string;
  githubBranchName?: string;
  githubPrUrl?: string;
  githubPrNumber?: number;
  /** Empty on tasks whose pull request was linked before Zync saved this. */
  githubPrState?: 'open' | 'closed' | 'merged' | null;
  merged?: boolean;
  commits?: { sha: string }[];
  githubIssueNumber?: number;
  githubIssueUrl?: string;
  githubIssueError?: string | null;
  /** The project keeps its tasks and GitHub Issues the same */
  issueSync?: boolean;
  projectId: string;
  projectName: string;
  projectOwnerId?: string;
  stepId: string;
  stepName: string;
  githubRepoName?: string;
  githubRepoOwner?: string;
}

/** Old tasks still carry the names used before the board had these columns. */
const LEGACY_STATUSES: Record<string, TaskStatus> = {
  Pending: 'Ready',
  Backlog: 'Ready',
  Completed: 'Done',
  'In Review': 'PR Raised',
};

export const normalizeStatus = (status?: string): TaskStatus => {
  if ((TASK_COLUMNS as readonly string[]).includes(status || '')) {return status as TaskStatus;}
  return LEGACY_STATUSES[status || ''] || 'Ready';
};

/** Only a task with an open pull request can be in PR Raised. */
export const hasOpenPullRequest = (task: Pick<TaskItem, 'githubPrUrl' | 'githubPrNumber' | 'githubPrState' | 'merged'>) =>
  Boolean(task.githubPrUrl || task.githubPrNumber) && !task.merged && (task.githubPrState || 'open') === 'open';

export const taskKey = (task: { number?: number }) => (task.number ? `TASK-${task.number}` : null);

/** Every task of the given projects, carrying the project and step it belongs to. */
export const flattenTasks = (projects: any[]): TaskItem[] =>
  projects.flatMap((project) =>
    (project.steps || []).flatMap((step: any) =>
      (step.tasks || []).map((task: any) => ({
        ...task,
        id: task._id || task.id,
        _id: task._id || task.id,
        status: normalizeStatus(task.status),
        projectId: project.id || project._id,
        projectName: project.name,
        projectOwnerId: project.ownerUid || project.ownerId,
        stepId: step._id || step.id,
        stepName: step.title || step.name || 'General',
        githubRepoName: project.githubRepoName || undefined,
        githubRepoOwner: project.githubRepoOwner || undefined,
        issueSync: Boolean(project.githubIssueSync),
      }))
    )
  );

/** 'YYYY-MM-DD' as that day on the reader's own calendar (new Date() would read it as UTC). */
export const parseDay = (value?: string | null): Date | null => {
  const parts = /^(\d{4})-(\d{2})-(\d{2})/.exec(value || '');
  return parts ? new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])) : null;
};

export const toDay = (date: Date) => format(date, 'yyyy-MM-dd');

export const isOverdue = (task: { dueDate?: string | null; status?: string }, now = new Date()) => {
  const due = parseDay(task.dueDate);
  const status = normalizeStatus(task.status);
  return Boolean(due) && status !== 'Done' && due! < startOfDay(now);
};

export const formatDueDate = (value?: string | null) => {
  const due = parseDay(value);
  if (!due) {return null;}
  if (isToday(due)) {return 'Today';}
  if (isTomorrow(due)) {return 'Tomorrow';}
  if (isYesterday(due)) {return 'Yesterday';}
  return format(due, due.getFullYear() === new Date().getFullYear() ? 'd MMM' : 'd MMM yyyy');
};

/** Tasks made before positions existed keep the order they were created in. */
export const orderOf = (task: TaskItem) => task.order ?? (new Date(task.createdAt || 0).getTime() || 0);

export const byOrder = (a: TaskItem, b: TaskItem) =>
  orderOf(a) - orderOf(b) || (a.number || 0) - (b.number || 0) || a.id.localeCompare(b.id);

const STEP = 1000;

/**
 * Positions to save so that `moved` sits at `index` of `others` (a sorted column
 * without it). Normally one: halfway between its neighbours. When the neighbours
 * share a position, the tasks after it are pushed down as far as needed.
 */
export const planOrder = (others: TaskItem[], index: number, moved: TaskItem): { task: TaskItem; order: number }[] => {
  const before = others[index - 1];
  const after = others[index];
  if (!before && !after) {return [{ task: moved, order: orderOf(moved) }];}
  if (!after) {return [{ task: moved, order: orderOf(before) + STEP }];}
  if (!before) {return [{ task: moved, order: orderOf(after) - STEP }];}

  const middle = (orderOf(before) + orderOf(after)) / 2;
  if (middle > orderOf(before) && middle < orderOf(after)) {return [{ task: moved, order: middle }];}

  let last = orderOf(before) + STEP;
  const plan = [{ task: moved, order: last }];
  for (const task of others.slice(index)) {
    if (orderOf(task) > last) {break;}
    last += STEP;
    plan.push({ task, order: last });
  }
  return plan;
};
