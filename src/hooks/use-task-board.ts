import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Project } from '@/api/projects';
import { updateTask } from '@/api/tasks';
import { useTaskUpdates } from '@/hooks/use-task-updates';
import { apiRequest } from '@/lib/api-request';
import { byOrder, flattenTasks, planOrder, TaskItem, TaskStatus } from '@/lib/tasks';

export type PivotMode = 'user' | 'repo' | 'team';

export interface BoardTeam {
  _id: string;
  id?: string;
  name: string;
  ownerId?: string;
  members?: string[];
  logoId?: string;
}

/** Everything the task board needs, shared by the desktop and the phone version. */
export const useTaskBoard = (currentUser: any, users: any[] = []) => {
  const [loading, setLoading] = useState(true);
  const [projects, setProjects] = useState<Project[]>([]);
  const [teams, setTeams] = useState<BoardTeam[]>([]);
  const [pivotMode, setPivotMode] = useState<PivotMode>('user');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [selectedTeamId, setSelectedTeamId] = useState('');
  const uid: string | undefined = currentUser?.uid;

  // While a move is being saved, an older list from the server must not undo it on screen.
  const pendingMoves = useRef(0);
  const latestLoad = useRef(0);

  const reload = useCallback(async () => {
    if (!uid) {return;}
    const load = ++latestLoad.current;
    const teamList = (path: string) => apiRequest<BoardTeam[]>(path).catch(() => []);
    try {
      const [fetchedProjects, owned, mine] = await Promise.all([
        apiRequest<Project[]>('/api/projects'),
        teamList('/api/teams/owned'),
        teamList('/api/teams/mine'),
      ]);
      if (load !== latestLoad.current || pendingMoves.current > 0) {return;}
      setProjects(fetchedProjects);
      setTeams([...new Map([...owned, ...mine].map((team) => [team._id || team.id, team])).values()]);
    } catch (error) {
      console.error('Failed to load task board data', error);
    } finally {
      setLoading(false);
    }
  }, [uid]);

  useEffect(() => {
    reload();
  }, [reload]);

  useTaskUpdates({
    userId: uid,
    projectIds: useMemo(() => projects.map((project) => project.id || project._id), [projects]),
    onTaskChange: reload,
  });

  const allTasks = useMemo(() => flattenTasks(projects), [projects]);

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
    return allTasks.filter(shown).sort(byOrder);
  }, [allTasks, teams, pivotMode, selectedProjectId, selectedTeamId, selectedUserId]);

  /** Changes tasks on screen at once, before the server has answered. */
  const patchTasks = (changes: Map<string, Partial<TaskItem>>) =>
    setProjects((current) =>
      current.map((project) => ({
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
    patchTasks(new Map(plan.map((step) => [step.task.id, step.changes])));
    try {
      for (const step of plan) {await updateTask(step.task, step.changes);}
    } finally {
      pendingMoves.current -= 1;
      await reload();
    }
  };

  return {
    loading, reload, projects, teams, allTasks, tasks, userOptions, moveTask,
    pivotMode, setPivotMode,
    selectedUserId, setSelectedUserId,
    selectedProjectId, setSelectedProjectId,
    selectedTeamId, setSelectedTeamId,
  };
};
