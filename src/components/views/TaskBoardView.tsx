/**
 * @fileoverview TaskBoardView.tsx
 * @module TaskBoardView
 *
 * Aggregated, cross-project Kanban board. Unlike the per-repository board that
 * used to live inside ProjectDetails ("My Workspace" -> open a repo -> "Task Board"),
 * this view lets the user pivot the board across their *entire* accessible task
 * graph by User, by Repo (single project), or by Team (many repos at once).
 *
 * Data source: `fetchProjects()` (same REST endpoint used by TasksView) returns
 * every project the current user owns, collaborates on, or has tasks assigned in,
 * each with nested `steps[].tasks[]`. This view flattens that graph, re-groups it
 * by the selected pivot, and feeds the result into the existing `KanbanBoard`
 * component (drag & drop + framer-motion column transitions).
 *
 * Real-time: `useTaskUpdates` joins the `/tasks` socket room for every project
 * currently represented on the board, so drag-and-drop status changes made by
 * any collaborator anywhere are reflected live without a manual refresh.
 */
import { useState } from 'react';
import { FolderKanban, Plus, RefreshCw, User as UserIcon, Users as UsersIcon } from 'lucide-react';
import { LoadFailed } from '@/components/LoadFailed';
import { NewTaskDialog } from '@/components/tasks/NewTaskDialog';
import { NoTasks } from '@/components/tasks/NoTasks';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { TeamLogoDisplay } from '@/components/ui/TeamLogoDisplay';
import KanbanBoard from '@/components/workspace/KanbanBoard';
import { PivotMode, useTaskBoard } from '@/hooks/use-task-board';
import type { TaskStatus } from '@/lib/tasks';
import { cn, getFullUrl, getUserInitials } from '@/lib/utils';
import { ViewLoading } from '@/loading/ViewLoading';

interface TaskBoardViewProps {
  currentUser: any;
  users?: any[];
}

const PIVOTS: { mode: PivotMode; label: string; icon: typeof UserIcon }[] = [
  { mode: 'user', label: 'By person', icon: UserIcon },
  { mode: 'repo', label: 'By project', icon: FolderKanban },
  { mode: 'team', label: 'By team', icon: UsersIcon },
];

const TaskBoardView = ({ currentUser, users = [] }: TaskBoardViewProps) => {
  const board = useTaskBoard(currentUser, users);
  const {
    loading, error, busy, reload, projects, teams, tasks, userOptions, moveTask, pivotMode, setPivotMode,
    selectedUserId, setSelectedUserId, selectedProjectId, setSelectedProjectId, selectedTeamId, setSelectedTeamId,
  } = board;
  const [newTaskStatus, setNewTaskStatus] = useState<TaskStatus | null>(null);

  if (loading) {return <ViewLoading />;}
  if (error) {return <LoadFailed error={error} busy={busy} onRetry={reload} />;}
  if (!projects.length) {return <NoTasks hasProjects={false} title="" hint="" />;}

  return (
    <div className="w-full h-full flex flex-col overflow-hidden bg-transparent">
      {/* Pivot Selector Bar */}
      <div className="shrink-0 px-6 pt-4 pb-3 flex flex-wrap items-center gap-3 border-b border-border/10">
        <div className="flex items-center gap-1 bg-card/50 border border-border/10 rounded-xl p-1 backdrop-blur-md">
          {PIVOTS.map(({ mode, label, icon: Icon }) => (
            <Button
              key={mode}
              size="sm"
              variant="ghost"
              onClick={() => setPivotMode(mode)}
              className={cn(
                'h-8 gap-1.5 text-xs rounded-lg',
                pivotMode === mode
                  ? 'bg-secondary text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </Button>
          ))}
        </div>

        {pivotMode === 'user' && (
          <Select value={selectedUserId} onValueChange={setSelectedUserId}>
            <SelectTrigger className="w-[220px] h-9 text-xs bg-card/50 border-border/10 backdrop-blur-md">
              <SelectValue placeholder="Choose a person" />
            </SelectTrigger>
            <SelectContent>
              {userOptions.map((u) => (
                <SelectItem key={u.uid} value={u.uid}>
                  <div className="flex items-center gap-2">
                    <Avatar className="h-5 w-5">
                      <AvatarImage src={getFullUrl(u.photoURL)} alt="" />
                      <AvatarFallback className="text-[10px]">
                        {getUserInitials({ displayName: u.displayName })}
                      </AvatarFallback>
                    </Avatar>
                    <span>{u.displayName}</span>
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {pivotMode === 'repo' && (
          <Select value={selectedProjectId} onValueChange={setSelectedProjectId}>
            <SelectTrigger className="w-[240px] h-9 text-xs bg-card/50 border-border/10 backdrop-blur-md">
              <SelectValue placeholder="Choose a project" />
            </SelectTrigger>
            <SelectContent>
              {projects.map((p) => (
                <SelectItem key={p._id || p.id} value={p.id || p._id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {pivotMode === 'team' && (
          <Select value={selectedTeamId} onValueChange={setSelectedTeamId}>
            <SelectTrigger className="w-[220px] h-9 text-xs bg-card/50 border-border/10 backdrop-blur-md">
              <SelectValue placeholder="Choose a team" />
            </SelectTrigger>
            <SelectContent>
              {teams.map((t) => (
                <SelectItem key={t._id || t.id} value={t._id || t.id || ''}>
                  <div className="flex items-center gap-2">
                    <TeamLogoDisplay logoId={t.logoId} teamName={t.name} className="rounded h-5 w-5" />
                    <span>{t.name}</span>
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        <div className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
          <span>{tasks.length === 1 ? '1 task' : `${tasks.length} tasks`}</span>
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8"
            onClick={() => reload()}
            aria-label="Refresh"
            title="Refresh"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </Button>
          <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setNewTaskStatus('Ready')}>
            <Plus className="w-3.5 h-3.5" /> New task
          </Button>
        </div>
      </div>

      {/* Board */}
      <div className="flex-1 overflow-hidden">
        <KanbanBoard
          tasks={tasks}
          users={users}
          onMoveTask={moveTask}
          onAddTask={setNewTaskStatus}
          onChanged={reload}
        />
      </div>

      <NewTaskDialog
        open={newTaskStatus !== null}
        onOpenChange={(open) => !open && setNewTaskStatus(null)}
        projects={projects}
        projectId={pivotMode === 'repo' ? selectedProjectId : undefined}
        status={newTaskStatus || undefined}
        assignedTo={pivotMode === 'user' ? currentUser?.uid : null}
        onCreated={reload}
      />
    </div>
  );
};

export default TaskBoardView;
