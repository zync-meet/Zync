import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Project } from '@/api/projects';
import { updateTask } from '@/api/tasks';
import { useTasks } from '@/hooks/use-tasks';
import { useRefreshProjects } from '@/hooks/useProjects';
import { apiRequest } from '@/lib/api-request';
import { planOrder, TaskItem, TaskStatus } from '@/lib/tasks';

export type PivotMode = 'user' | 'repo' | 'team';

export interface BoardTeam {
  _id: string;
  id?: string;
  name: string;
  ownerId?: string;
  members?: string[];
  logoId?: string;
}

const NO_TEAMS: BoardTeam[] = [];

/** Everything the task board needs, shared by the desktop and the phone version. */
export const useTaskBoard = (currentUser: any, users: any[] = []) => {
  const uid: string | undefined = currentUser?.uid;
  const queryClient = useQueryClient();
  const pendingMoves = useRef(0);
  const refresh = useRefreshProjects();
  // News that arrives during a move would put the card back for a moment.
  const reload = useCallback(() => (pendingMoves.current > 0 ? undefined : refresh()), [refresh]);
  const { projects, tasks: allTasks, loading, error, busy } = useTasks(uid, reload);
  const { data: teams = NO_TEAMS } = useQuery({
    queryKey: ['board-teams', uid],
    queryFn: async () => {
      const [owned, mine] = await Promise.all([apiRequest<BoardTeam[]>('/api/teams/owned'), apiRequest<BoardTeam[]>('/api/teams/mine')]);
      return [...new Map([...owned, ...mine].map((team) => [team._id || team.id, team])).values()];
    },
    enabled: !!uid,
  });
  const [pivotMode, setPivotMode] = useState<PivotMode>('repo');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [selectedTeamId, setSelectedTeamId] = useState('');

  const userOptions = useMemo(() => {
    const options = new Map<string, { uid: string; displayName: string; photoURL?: string }>();
    if (uid) {
      options.set(uid, {
        uid,
        displayName: `${currentUser.displayName || currentUser.email || 'Me'} (You)`,
        photoURL: currentUser.photoURL,
      });
    }
    allTasks.forEach((task) => {
      if (!task.assignedTo || options.has(task.assignedTo)) {return;}
      const known = users.find((user) => user.uid === task.assignedTo);
      options.set(task.assignedTo, {
        uid: task.assignedTo,
        displayName: known?.displayName || task.assignedToName || known?.email || 'Unknown',
        photoURL: known?.photoURL,
      });
    });
    return [...options.values()];
  }, [allTasks, users, uid, currentUser]);

  useEffect(() => {
    if (!selectedUserId && uid) {setSelectedUserId(uid);}
  }, [uid, selectedUserId]);
  useEffect(() => {
    if (!selectedProjectId && projects.length > 0) {setSelectedProjectId(projects[0].id || projects[0]._id);}
  }, [projects, selectedProjectId]);
  useEffect(() => {
    if (!selectedTeamId && teams.length > 0) {setSelectedTeamId(teams[0]._id || teams[0].id || '');}
  }, [teams, selectedTeamId]);

  const tasks = useMemo(() => {
    const team = teams.find((item) => (item._id || item.id) === selectedTeamId);
    const teamUids = new Set([...(team?.members || []), team?.ownerId].filter(Boolean));
    const shown = {
      repo: (task: TaskItem) => task.projectId === selectedProjectId,
      user: (task: TaskItem) => task.assignedTo === selectedUserId,
      team: (task: TaskItem) => Boolean(task.assignedTo) && teamUids.has(task.assignedTo!),
    }[pivotMode];
    return allTasks.filter(shown);
  }, [allTasks, teams, pivotMode, selectedProjectId, selectedTeamId, selectedUserId]);

  /** Changes tasks on screen at once, before the server has answered. */
  const patchTasks = (changes: Map<string, Partial<TaskItem>>) =>
    queryClient.setQueryData<Project[]>(['projects', uid], (current) =>
      current?.map((project) => ({
        ...project,
        steps: (project.steps || []).map((step) => ({
          ...step,
          tasks: (step.tasks || []).map((task: any) => ({ ...task, ...changes.get(task._id || task.id) })),
        })),
      }))
    );

  /** Puts a task in a column, at `index` among the shown tasks of that column. Rejects when it was not saved. */
  const moveTask = async (task: TaskItem, status: TaskStatus, index: number) => {
    const column = tasks.filter((item) => item.status === status && item.id !== task.id);
    const plan = planOrder(column, index, task).map(({ task: item, order }) => ({
      task: item,
      changes: { order, ...(item.id === task.id && item.status !== status ? { status } : {}) },
    }));
    pendingMoves.current += 1;
    queryClient.cancelQueries({ queryKey: ['projects'] }, { revert: false });
    patchTasks(new Map(plan.map((step) => [step.task.id, step.changes])));
    try {
      for (const step of plan) {await updateTask(step.task, step.changes);}
    } finally {
      pendingMoves.current -= 1;
      await reload();
    }
  };

  return {
    loading, error, busy, reload, projects, teams, allTasks, tasks, userOptions, moveTask,
    pivotMode, setPivotMode,
    selectedUserId, setSelectedUserId,
    selectedProjectId, setSelectedProjectId,
    selectedTeamId, setSelectedTeamId,
  };
};
