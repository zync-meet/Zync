import type { RepoDetails } from '@/api/projects';
import { apiRequest } from '@/lib/api-request';
import { cachedRequest } from '@/lib/cached-request';
import type { TaskItem } from '@/lib/tasks';

type TaskRef = Pick<TaskItem, 'id' | 'projectId' | 'stepId'>;

export interface TaskCommit {
  id: string;
  sha: string;
  message: string;
  date?: string | null;
  url?: string | null;
  author?: string;
  matchedBy?: 'number' | 'branch' | 'ai';
}

export interface GitActivity {
  commits: TaskCommit[];
  prUrl: string | null;
  prNumber: number | null;
  prState: 'open' | 'closed' | 'merged' | null;
}

export interface IssueSyncResult {
  enabled: boolean;
  /** False when GitHub does not tell Zync about changes to Issues. */
  live: boolean;
  added?: number;
  updated?: number;
  complete?: boolean;
  project: any;
}

const taskPath = ({ projectId, id }: TaskRef) => `/api/projects/${projectId}/tasks/${id}`;

export const fetchGitActivity = ({ projectId, stepId, id }: TaskRef) =>
  apiRequest<GitActivity>(`/api/projects/${projectId}/steps/${stepId}/tasks/${id}/git-activity`);

export const unlinkCommit = (task: TaskRef, commitId: string) =>
  apiRequest(`${taskPath(task)}/commits/${commitId}`, { method: 'DELETE' });

export const mergePullRequest = (taskId: string) => apiRequest(`/api/projects/tasks/${taskId}/merge-pr`, { method: 'POST' });

export const createIssue = (task: TaskRef) => apiRequest(`${taskPath(task)}/issue`, { method: 'POST' });

export const retryIssue = (task: TaskRef) => apiRequest(`${taskPath(task)}/issue/retry`, { method: 'POST' });

export const setIssueSync = (projectId: string, enabled: boolean) =>
  apiRequest<IssueSyncResult>(`/api/projects/${projectId}/issue-sync`, { method: 'PUT', body: { enabled } });

export const syncIssuesNow = (projectId: string) =>
  apiRequest<IssueSyncResult>(`/api/projects/${projectId}/issue-sync/now`, { method: 'POST' });

/** A repository as the Repositories page shows it. */
export interface OwnRepo extends RepoDetails {
  id: number;
  name: string;
  owner: string;
  ownerPicture: string;
  url: string;
  language: string | null;
  stars: number;
  forks: number;
  visibility: string;
  updatedAt: string;
  canEdit: boolean;
}

/** `more` is true when there are too many to show them all. */
export const fetchOwnRepos = () => cachedRequest<{ repos: OwnRepo[]; more: boolean }>('repositories', '/api/github/repos');

export const updateOwnRepo = ({ owner, name }: OwnRepo, details: RepoDetails) =>
  apiRequest(`/api/github/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/settings`, { method: 'PATCH', body: details });
