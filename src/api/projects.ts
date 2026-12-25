import { ApiError, apiRequest, OfflineError } from '@/lib/api-request';
import type { Architecture } from '@/lib/architecture';
import { getAuthHeaders } from '@/lib/auth-headers';
import { cachedRequest } from '@/lib/cached-request';
import { withWaitingChanges } from '@/lib/offline-tasks';
import { waitingItems } from '@/lib/outbox';
import { API_BASE_URL } from '@/lib/utils';

export interface Project {
  id: string;
  /** The same as `id`, for older code. */
  _id: string;
  name: string;
  description: string;
  ownerUid: string;
  ownerId: string;
  owner?: { uid: string; displayName: string; photoURL?: string | null } | null;
  team?: string[];
  steps: any[];
  createdAt: string;
  githubRepoName?: string | null;
  githubRepoOwner?: string | null;
  /** Set while GitHub cannot find the repository. */
  githubDisconnectedAt?: string | null;
  architecture?: Architecture | null;
}

export interface TaskSearchResult {
  id: string;
  title: string;
  projectId: string;
  projectName: string;
  status: string;
  stepName: string;
}

export interface Repo {
  id: number;
  name: string;
  full_name: string;
  description?: string | null;
  private?: boolean;
  owner: string;
}

export interface RepoDetails {
  description: string;
  homepage: string;
  topics: string[];
}

export type RepoAccess = 'yes' | 'invited' | 'no' | 'no-github';

type RepoRef = { githubRepoName: string | null; githubRepoOwner: string | null };

/** All projects of the person, with changes that still wait on this device. */
export const fetchProjects = async (): Promise<Project[]> => {
  const projects = await cachedRequest<Project[]>('projects', '/api/projects');
  return withWaitingChanges(projects, await waitingItems());
};

export const fetchProject = async (projectId: string): Promise<Project> => {
  const project = await cachedRequest<Project>(`project:${projectId}`, `/api/projects/${projectId}`);
  return withWaitingChanges([project], await waitingItems())[0];
};

export const searchTasks = (query: string, userId: string): Promise<TaskSearchResult[]> =>
  apiRequest<TaskSearchResult[]>(`/api/projects/tasks/search?query=${encodeURIComponent(query)}&userId=${userId}`).catch(() => []);

/** With `newRepo`, a GitHub repository is made for the project. */
export const createProject = (input: { name: string; description?: string; newRepo?: { isPrivate: boolean } } & Partial<RepoRef>) =>
  apiRequest<Project>('/api/projects', { method: 'POST', body: input });

export const updateProject = (projectId: string, changes: Partial<Pick<Project, 'name' | 'description'> & RepoRef>) =>
  apiRequest<Project>(`/api/projects/${projectId}`, { method: 'PATCH', body: changes });

export const deleteProject = (projectId: string) => apiRequest(`/api/projects/${projectId}`, { method: 'DELETE' });

/** Removes somebody from a project. With their own uid, a person leaves it. */
export const removeMember = (projectId: string, uid: string) => apiRequest(`/api/projects/${projectId}/team/${uid}`, { method: 'DELETE' });

/** The AI plans the project from its description. `warning` tells what did not work besides that. */
export const planProject = (projectId: string) =>
  apiRequest<Project & { warning?: string }>(`/api/projects/${projectId}/plan`, { method: 'POST' });

/** Follows renamed repositories and marks deleted ones. */
export const checkRepos = () => apiRequest<{ changed: boolean }>('/api/projects/sync', { method: 'POST' });

export const fetchRepos = () => apiRequest<{ repos: Repo[] }>('/api/github/user-repos?refresh=1').then(({ repos }) => repos);

export const fetchRepoDetails = (projectId: string) => apiRequest<RepoDetails>(`/api/projects/${projectId}/repo`);

export const updateRepoDetails = (projectId: string, details: RepoDetails) =>
  apiRequest(`/api/projects/${projectId}/repo`, { method: 'PUT', body: details });

export const fetchRepoAccess = (projectId: string) => apiRequest<Record<string, RepoAccess>>(`/api/projects/${projectId}/repo/people`);

export const giveRepoAccess = (projectId: string, uid: string) =>
  apiRequest(`/api/projects/${projectId}/repo/people/${uid}`, { method: 'PUT' });

/** The README of the repository as Markdown; empty when there is none. */
export const fetchReadme = async ({ githubRepoOwner, githubRepoName }: Project): Promise<string> => {
  const query = new URLSearchParams({ owner: githubRepoOwner || '', repo: githubRepoName || '' });
  const response = await fetch(`${API_BASE_URL}/api/github/readme?${query}`, { headers: await getAuthHeaders() }).catch(() => {
    throw new OfflineError('Could not reach the server. Check your connection and try again.');
  });
  if (response.ok) {return response.text();}
  if (response.status === 404) {return '';}
  throw new ApiError((await response.json().catch(() => null))?.message || 'The README could not be loaded', response.status);
};
