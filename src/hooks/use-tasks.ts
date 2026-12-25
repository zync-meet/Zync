import { useMemo } from 'react';
import { useTaskUpdates } from '@/hooks/use-task-updates';
import { useProjects, useRefreshProjects } from '@/hooks/useProjects';
import { byOrder, flattenTasks } from '@/lib/tasks';

/** Every task this person can see, kept up to date while others work on them. */
export const useTasks = (uid?: string, onNews?: () => unknown) => {
  const { data, error, isFetching } = useProjects();
  const reload = useRefreshProjects();
  const projects = useMemo(() => data || [], [data]);
  useTaskUpdates({ userId: uid, projectIds: useMemo(() => projects.map(({ id }) => id), [projects]), onTaskChange: onNews || reload });
  const tasks = useMemo(() => flattenTasks(projects).sort(byOrder), [projects]);
  /** Only when there is nothing to show. Later failures keep what is on the screen. */
  return { projects, tasks, reload, busy: isFetching, loading: !data && !error, error: data ? null : error };
};
