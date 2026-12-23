import { apiRequest } from '@/lib/api-request';
import type { Architecture, ArchitectureChange } from '@/lib/architecture';
import type { TaskPriority } from '@/lib/tasks';

export interface TaskSuggestion {
  title: string;
  description: string | null;
  priority: TaskPriority | null;
  stepId: string;
  stepName: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

type WithArchitecture = { architecture?: Architecture };

export const fetchProject = (projectId: string) => apiRequest(`/api/projects/${projectId}`);

/** Reads the code of the project's repository again. */
export const analyzeArchitecture = (projectId: string) =>
  apiRequest(`/api/projects/${projectId}/analyze-architecture`, { method: 'POST', body: { forceRefresh: true } });

export const applyArchitectureChanges = (projectId: string, changes: ArchitectureChange[]) =>
  apiRequest<{ project: WithArchitecture }>(`/api/projects/${projectId}/architecture/changes`, { method: 'POST', body: { changes } });

export const suggestTasks = (projectId: string, focus: string) =>
  apiRequest<{ suggestions: TaskSuggestion[] }>(`/api/projects/${projectId}/task-suggestions`, { method: 'POST', body: { focus } });

export const askArchitect = (projectId: string, message: string, history: ChatMessage[]) =>
  apiRequest<{ reply: string; changes: ArchitectureChange[] }>('/api/architecture-agent/chat', {
    method: 'POST',
    body: { projectId, message, history },
  });

export const fetchAiQuota = () =>
  apiRequest<{ gensUsed: number; gensLimit: number; resetOn: string }>('/api/architecture-agent/quota');
