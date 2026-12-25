import { useCallback, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { checkRepos, fetchProject, fetchProjects, type Project } from '@/api/projects';
import { useMe } from '@/hooks/useMe';
import { ApiError } from '@/lib/api-request';
import { createAuthedSocket } from '@/lib/authed-socket';
import { auth } from '@/lib/firebase';
import { SOCKET_BASE_URL } from '@/lib/utils';

export const useProjects = () => {
  const uid = auth.currentUser?.uid;
  return useQuery<Project[]>({
    queryKey: ['projects', uid],
    queryFn: fetchProjects,
    enabled: !!uid,
    refetchOnMount: 'always',
  });
};

export const useProject = (id: string) =>
  useQuery<Project>({
    queryKey: ['project', id],
    queryFn: () => fetchProject(id),
    enabled: !!id,
    refetchOnMount: 'always',
    retry: (failures, error) => !(error instanceof ApiError) && failures < 1,
  });

/** Loads the list again, and one project when its id is given. */
export const useRefreshProjects = (id?: string) => {
  const queryClient = useQueryClient();
  return useCallback(
    () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['projects'] }),
        id ? queryClient.invalidateQueries({ queryKey: ['project', id] }) : undefined,
      ]),
    [queryClient, id]
  );
};

/** Loads projects again when somebody changes one. */
export const useProjectNews = (id?: string) => {
  const refresh = useRefreshProjects(id);
  useEffect(() => {
    const socket = createAuthedSocket(SOCKET_BASE_URL || '/');
    socket.on('projectUpdate', refresh);
    return () => {
      socket.disconnect();
    };
  }, [refresh]);
};

/** Looks once whether the repositories of the projects were renamed or deleted. */
export const useRepoCheck = () => {
  const refresh = useRefreshProjects();
  const connected = Boolean(useMe().data?.githubIntegration?.connected);
  useEffect(() => {
    if (!connected) {return;}
    checkRepos().then(
      ({ changed }) => {
        if (changed) {refresh();}
      },
      (error) => console.warn('[GitHub] The repositories were not checked:', error.message)
    );
  }, [connected, refresh]);
};
