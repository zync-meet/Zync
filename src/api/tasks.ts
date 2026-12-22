import { apiRequest } from '@/lib/api-request';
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
export const createTask = (projectId: string, stepId: string | null, fields: TaskChanges) =>
  apiRequest(`/api/projects/${projectId}/${stepId ? `steps/${stepId}/tasks` : 'quick-task'}`, { method: 'POST', body: fields });

export const updateTask = (task: TaskRef, changes: TaskChanges) =>
  apiRequest(stepTaskPath(task), { method: 'PUT', body: changes });

export const deleteTask = (task: TaskRef) => apiRequest(stepTaskPath(task), { method: 'DELETE' });

export const fetchComments = (task: TaskRef) => apiRequest<TaskComment[]>(`${taskPath(task)}/comments`);
export const addComment = (task: TaskRef, text: string) =>
  apiRequest<TaskComment>(`${taskPath(task)}/comments`, { method: 'POST', body: { text } });
export const deleteComment = (task: TaskRef, commentId: string) =>
  apiRequest(`${taskPath(task)}/comments/${commentId}`, { method: 'DELETE' });

type WithSubtasks = Pick<TaskItem, 'subtasks'>;
export const addSubtask = (task: TaskRef, title: string) =>
  apiRequest<WithSubtasks>(`${taskPath(task)}/subtasks`, { method: 'POST', body: { title } });
export const updateSubtask = (task: TaskRef, subtaskId: string, changes: { title?: string; done?: boolean }) =>
  apiRequest<WithSubtasks>(`${taskPath(task)}/subtasks/${subtaskId}`, { method: 'PATCH', body: changes });
export const deleteSubtask = (task: TaskRef, subtaskId: string) =>
  apiRequest<WithSubtasks>(`${taskPath(task)}/subtasks/${subtaskId}`, { method: 'DELETE' });
