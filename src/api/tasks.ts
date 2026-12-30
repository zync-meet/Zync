import { apiRequest } from '@/lib/api-request';
import { newId } from '@/lib/offline-tasks';
import { QUEUED, sendLater } from '@/lib/outbox';
import type { TaskItem } from '@/lib/tasks';

export interface Assignee {
  uid: string;
  displayName: string;
  photoURL: string | null;
  /** False for a team mate who joins the project when a task is given to them. */
  inProject: boolean;
}

export interface TaskComment {
  id: string;
  text: string;
  createdAt: string;
  authorId: string;
  authorName: string;
  authorPhotoURL: string | null;
}

export type TaskChanges = Partial<
  Pick<TaskItem, 'title' | 'description' | 'status' | 'priority' | 'dueDate' | 'labels' | 'order' | 'assignedTo'>
>;

type TaskRef = Pick<TaskItem, 'id' | 'projectId' | 'stepId'>;

const taskPath = ({ projectId, id }: TaskRef) => `/api/projects/${projectId}/tasks/${id}`;
const stepTaskPath = ({ projectId, stepId, id }: TaskRef) => `/api/projects/${projectId}/steps/${stepId}/tasks/${id}`;

export const fetchAssignees = (projectId: string) => apiRequest<Assignee[]>(`/api/projects/${projectId}/assignees`);

/** Without a step, the server puts the task in the project's backlog. */
/*
 * These four also work without a connection: the change is kept on this device
 * and sent later. They then answer QUEUED (see lib/outbox).
 */
export const createTask = (projectId: string, stepId: string | null, fields: TaskChanges) => {
  const id = newId();
  return sendLater({
    kind: 'task',
    scope: projectId,
    method: 'POST',
    path: `/api/projects/${projectId}/${stepId ? `steps/${stepId}/tasks` : 'quick-task'}`,
    body: { ...fields, id },
    label: fields.title || 'New task',
    task: { action: 'create', id, stepId },
  });
};
export const updateTask = (task: TaskRef & { title?: string }, changes: TaskChanges) =>
  sendLater({
    kind: 'task',
    scope: task.projectId,
    method: 'PUT',
    path: stepTaskPath(task),
    body: changes,
    label: task.title || 'Task',
    task: { action: 'update', id: task.id },
  });
export const deleteTask = (task: TaskRef & { title?: string }) =>
  sendLater({
    kind: 'task',
    scope: task.projectId,
    method: 'DELETE',
    path: stepTaskPath(task),
    body: {},
    label: task.title || 'Task',
    task: { action: 'delete', id: task.id },
  });
export const addComment = (task: TaskRef, text: string): Promise<TaskComment | typeof QUEUED> => {
  const id = newId();
  return sendLater({
    kind: 'task',
    scope: task.projectId,
    method: 'POST',
    path: `${taskPath(task)}/comments`,
    body: { id, text },
    label: 'Comment',
    task: { action: 'comment', id: task.id },
  });
};
export const fetchComments = (task: TaskRef) => apiRequest<TaskComment[]>(`${taskPath(task)}/comments`);
export const deleteComment = (task: TaskRef, commentId: string) =>
  apiRequest(`${taskPath(task)}/comments/${commentId}`, { method: 'DELETE' });

type WithSubtasks = Pick<TaskItem, 'subtasks'>;
export const addSubtask = (task: TaskRef, title: string) =>
  apiRequest<WithSubtasks>(`${taskPath(task)}/subtasks`, { method: 'POST', body: { title } });
export const updateSubtask = (task: TaskRef, subtaskId: string, changes: { title?: string; done?: boolean }) =>
  apiRequest<WithSubtasks>(`${taskPath(task)}/subtasks/${subtaskId}`, { method: 'PATCH', body: changes });
export const deleteSubtask = (task: TaskRef, subtaskId: string) =>
  apiRequest<WithSubtasks>(`${taskPath(task)}/subtasks/${subtaskId}`, { method: 'DELETE' });
