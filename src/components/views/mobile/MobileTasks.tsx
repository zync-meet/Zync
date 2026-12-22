import { useEffect, useMemo, useState } from 'react';
import { Inbox, RefreshCw, ChevronDown, User as UserIcon, Users as UsersIcon } from 'lucide-react';
import { NewTaskDialog } from '@/components/tasks/NewTaskDialog';
import { TaskBadges } from '@/components/tasks/TaskBadges';
import { TaskDialog } from '@/components/tasks/TaskDialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { TeamLogoDisplay } from '@/components/ui/TeamLogoDisplay';
import { Github as GithubIconComp } from '@/components/ui/GithubIcon';
import { PivotMode, useTaskBoard } from '@/hooks/use-task-board';
import { TASK_COLUMNS, TaskItem, taskKey } from '@/lib/tasks';
import { cn, getUserInitials } from '@/lib/utils';

type ViewMode = 'list' | 'board' | 'assigned';

interface MobileTasksProps {
  currentUser: any;
  users?: any[];
}

const MobileTasks = ({ currentUser, users = [] }: MobileTasksProps) => {
  const {
    loading, reload, projects, teams, allTasks: everyTask, tasks: allTasks, userOptions, pivotMode, setPivotMode,
    selectedUserId, setSelectedUserId, selectedProjectId, setSelectedProjectId, selectedTeamId, setSelectedTeamId,
  } = useTaskBoard(currentUser, users);
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [activeTask, setActiveTask] = useState<TaskItem | null>(null);
  const [newTaskOpen, setNewTaskOpen] = useState(false);
  const [pivotSheetOpen, setPivotSheetOpen] = useState(false);
  const [expandedColumns, setExpandedColumns] = useState<Record<string, boolean>>(
    Object.fromEntries(TASK_COLUMNS.map((column) => [column, true]))
  );

  // The + button in the bottom bar belongs to the layout, which announces a tap like this.
  useEffect(() => {
    const open = () => setNewTaskOpen(true);
    window.addEventListener('mobile-task-new', open);
    return () => window.removeEventListener('mobile-task-new', open);
  }, []);

  const tasksByColumn = useMemo(
    () => Object.fromEntries(TASK_COLUMNS.map((column) => [column, allTasks.filter((task) => task.status === column)])),
    [allTasks]
  );

  const assignedTasksByProject = useMemo(() => {
    const grouped: Record<string, TaskItem[]> = {};
    everyTask
      .filter((task) => [task.createdBy, task.assignedBy].includes(currentUser?.uid))
      .filter((task) => task.assignedTo && task.assignedTo !== currentUser?.uid)
      .forEach((task) => (grouped[task.projectName] ||= []).push(task));
    return grouped;
  }, [everyTask, currentUser]);

  const pivotLabel = pivotMode === 'user'
    ? userOptions.find(u => u.uid === selectedUserId)?.displayName || 'Select user'
    : pivotMode === 'repo'
    ? projects.find(p => (p.id || p._id) === selectedProjectId)?.name || 'Select project'
    : teams.find(t => (t._id || t.id) === selectedTeamId)?.name || 'Select team';

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full text-sm text-muted-foreground">
        <RefreshCw className="h-4 w-4 animate-spin mr-2" /> Loading tasks…
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      {/* Header with view toggle + pivot selector */}
      <div className="pl-4 pr-14 py-3 shrink-0 space-y-2 border-b border-border/10">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Tasks</h2>
          <div className="flex items-center gap-1 bg-secondary/50 rounded-lg p-0.5">
            <button
              onClick={() => setViewMode('list')}
              className={cn('px-3 py-1 text-xs rounded-md transition-colors', viewMode === 'list' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground')}
            >List</button>
            <button
              onClick={() => setViewMode('board')}
              className={cn('px-3 py-1 text-xs rounded-md transition-colors', viewMode === 'board' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground')}
            >Board</button>
            <button
              onClick={() => setViewMode('assigned')}
              className={cn('px-3 py-1 text-xs rounded-md transition-colors', viewMode === 'assigned' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground')}
            >Assigned</button>
          </div>
        </div>

        {/* Pivot selector */}
        <button
          onClick={() => setPivotSheetOpen(true)}
          className="flex items-center justify-between w-full p-2.5 bg-secondary/30 rounded-lg text-sm"
        >
          <span className="flex items-center gap-2 truncate">
            {pivotMode === 'user' && <UserIcon className="w-4 h-4 text-muted-foreground" />}
            {pivotMode === 'repo' && <GithubIconComp className="w-4 h-4 text-muted-foreground" />}
            {pivotMode === 'team' && <UsersIcon className="w-4 h-4 text-muted-foreground" />}
            <span className="truncate">{pivotLabel}</span>
          </span>
          <ChevronDown className="w-4 h-4 text-muted-foreground" />
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-hidden">
        {allTasks.length === 0 && viewMode !== 'assigned' ? (
          <div className="flex flex-col items-center justify-center h-full text-center px-4">
            <div className="w-16 h-16 rounded-2xl bg-secondary/50 flex items-center justify-center mb-4">
              <Inbox className="w-8 h-8 text-muted-foreground" strokeWidth={1.5} />
            </div>
            <h3 className="font-semibold">No tasks</h3>
            <p className="text-sm text-muted-foreground mt-1">
              {pivotMode === 'user' && 'No tasks assigned to this user.'}
              {pivotMode === 'repo' && 'This project has no tasks yet.'}
              {pivotMode === 'team' && 'No tasks for this team.'}
            </p>
          </div>
        ) : viewMode === 'list' ? (
          /* List View */
          <div className="h-full overflow-y-auto px-4 py-3 space-y-2">
            {allTasks.map(task => {
              const assignee = users.find(u => u.uid === task.assignedTo);
              const photoURL = assignee?.photoURL;
              const assignedLabel = assignee?.displayName || task.assignedToName || 'Unassigned';
              const assignedInitials = getUserInitials({ displayName: assignedLabel });
              return (
                <div
                  key={task._id || task.id}
                  onClick={() => setActiveTask(task)}
                  className="p-3 rounded-xl border border-border/10 bg-card/50 active:scale-[0.98] transition-transform cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <span className="text-sm font-medium leading-snug line-clamp-2 flex-1">{task.title}</span>
                    <Badge variant="secondary" className="text-[10px] shrink-0">{task.status}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground truncate mb-2">{[taskKey(task), task.projectName, task.stepName].filter(Boolean).join(' · ')}</p>
                  <TaskBadges task={task} className="mb-2" />
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <Avatar className="w-5 h-5">
                        {photoURL && <AvatarImage src={photoURL} alt={assignedLabel} />}
                        <AvatarFallback className="text-[9px]">{assignedInitials || 'U'}</AvatarFallback>
                      </Avatar>
                      <span className="text-[11px] text-muted-foreground truncate max-w-[80px]">{assignedLabel}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : viewMode === 'board' ? (
          /* Board View - vertical stacked rows */
          <div className="h-full overflow-y-auto px-4 py-3 space-y-3">
            {TASK_COLUMNS.map(column => (
              <div key={column} className="rounded-xl border border-border/10 bg-secondary/5 overflow-hidden">
                <button
                  onClick={() => setExpandedColumns(prev => ({ ...prev, [column]: !prev[column] }))}
                  className="w-full flex items-center justify-between px-3 py-2.5 bg-secondary/30"
                >
                  <span className="font-semibold text-xs tracking-wide">{column}</span>
                  <div className="flex items-center gap-1.5">
                    <Badge variant="secondary" className="text-[10px] h-5">{tasksByColumn[column].length}</Badge>
                    <ChevronDown className={cn('w-4 h-4 text-muted-foreground transition-transform', expandedColumns[column] && 'rotate-180')} />
                  </div>
                </button>
                {expandedColumns[column] && (
                  <div className="p-2 space-y-2">
                    {tasksByColumn[column].map(task => {
                      const assignee = users.find(u => u.uid === task.assignedTo);
                      const photoURL = assignee?.photoURL;
                      const assignedLabel = assignee?.displayName || task.assignedToName || 'U';
                      const assignedInitials = getUserInitials({ displayName: assignedLabel });
                      return (
                        <div
                          key={task._id || task.id}
                          onClick={() => setActiveTask(task)}
                          className="p-2.5 rounded-lg border border-border/10 bg-card/50 active:scale-[0.98] transition-transform cursor-pointer"
                        >
                          <span className="block text-sm font-medium leading-snug line-clamp-2 mb-1.5">{task.title}</span>
                          <p className="text-[10px] text-muted-foreground truncate mb-2">{[taskKey(task), task.projectName].filter(Boolean).join(' · ')}</p>
                          <TaskBadges task={task} className="mb-2" />
                          {task.assignedTo && (
                            <div className="flex items-center justify-between gap-2">
                              <Avatar className="w-5 h-5">
                                {photoURL && <AvatarImage src={photoURL} alt={assignedLabel} />}
                                <AvatarFallback className="text-[9px]">{assignedInitials || 'U'}</AvatarFallback>
                              </Avatar>
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {tasksByColumn[column].length === 0 && (
                      <div className="text-center text-xs text-muted-foreground py-3">Empty</div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : viewMode === 'assigned' ? (
          /* Assigned View - 3 per row grid */
          <div className="h-full overflow-y-auto px-4 py-3 space-y-5">
            {Object.keys(assignedTasksByProject).length === 0 ? (
              <div className="flex flex-col items-center justify-center h-48 text-muted-foreground border border-dashed border-border/20 rounded-xl bg-background/30">
                <UsersIcon className="w-8 h-8 mb-2 opacity-50" />
                <p className="text-sm">You haven't assigned any tasks yet.</p>
              </div>
            ) : (
              Object.entries(assignedTasksByProject).map(([projectName, tasks]) => (
                <div key={projectName} className="space-y-3">
                  <h3 className="font-semibold text-sm flex items-center gap-2 px-1 text-foreground/90">
                    <div className="w-1.5 h-1.5 rounded-full bg-primary/60"></div>
                    {projectName}
                  </h3>
                  <div className="grid grid-cols-3 gap-2">
                    {tasks.map(task => {
                      const assignee = users.find(u => u.uid === task.assignedTo);
                      const photoURL = assignee?.photoURL;
                      const assignedLabel = assignee?.displayName || task.assignedToName || 'U';
                      const assignedInitials = getUserInitials({ displayName: assignedLabel });
                      
                      return (
                        <div
                          key={task._id || task.id}
                          onClick={() => setActiveTask(task)}
                          className="p-2.5 flex flex-col justify-between rounded-xl border border-border/10 bg-card/50 active:scale-[0.98] transition-transform cursor-pointer overflow-hidden"
                        >
                          <div>
                            <span className="block text-[11px] font-medium leading-snug line-clamp-2 mb-2 text-foreground/90">{task.title}</span>
                            <Badge variant="secondary" className={cn("text-[9px] px-1.5 py-0 h-4 mb-2 shadow-sm font-semibold border-none", 
                              task.status === 'Done' ? 'bg-emerald-500/15 text-emerald-500' :
                              task.status === 'In Progress' ? 'bg-amber-500/15 text-amber-500' :
                              task.status === 'PR Raised' ? 'bg-purple-500/15 text-purple-500' : 
                              task.status === 'Active' ? 'bg-sky-500/15 text-sky-500' :
                              'bg-slate-500/15 text-slate-500'
                            )}>{task.status || 'Ready'}</Badge>
                          </div>
                          <div className="flex flex-col gap-1.5 mt-2 border-t border-border/10 pt-2">
                            <div className="flex items-center gap-1.5">
                              <Avatar className="w-4 h-4 shrink-0 shadow-sm border border-border/20">
                                {photoURL && <AvatarImage src={photoURL} alt={assignedLabel} />}
                                <AvatarFallback className="text-[7px] bg-secondary/80 text-foreground">{assignedInitials}</AvatarFallback>
                              </Avatar>
                              <span className="text-[9px] text-muted-foreground truncate font-medium">{assignedLabel}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        ) : null}
      </div>

      {/* Pivot Selection Sheet */}
      <Sheet open={pivotSheetOpen} onOpenChange={setPivotSheetOpen}>
        <SheetContent side="bottom" className="p-0">
          <SheetHeader className="sr-only">
            <SheetTitle>Filter Tasks</SheetTitle>
            <SheetDescription>Choose how to filter tasks.</SheetDescription>
          </SheetHeader>
          <div className="px-4 py-3 border-b border-border/10">
            <h2 className="font-semibold text-lg">Filter By</h2>
          </div>
          <div className="p-4 space-y-4">
            {/* Pivot mode */}
            <div className="flex gap-2">
              {[
                { mode: 'user' as PivotMode, label: 'User', icon: UserIcon },
                { mode: 'repo' as PivotMode, label: 'Repo', icon: GithubIconComp },
                { mode: 'team' as PivotMode, label: 'Team', icon: UsersIcon },
              ].map(({ mode, label, icon: Icon }) => (
                <button
                  key={mode}
                  onClick={() => setPivotMode(mode)}
                  className={cn(
                    'flex-1 flex flex-col items-center gap-1 p-3 rounded-xl border text-xs transition-colors',
                    pivotMode === mode ? 'border-foreground/20 bg-secondary/50 text-foreground' : 'border-border/10 text-muted-foreground'
                  )}
                >
                  <Icon className="w-4 h-4" />
                  {label}
                </button>
              ))}
            </div>

            {/* Selectors */}
            {pivotMode === 'user' && (
              <Select value={selectedUserId} onValueChange={setSelectedUserId}>
                <SelectTrigger className="w-full h-10"><SelectValue placeholder="Select user" /></SelectTrigger>
                <SelectContent>
                  {userOptions.map(u => (
                    <SelectItem key={u.uid} value={u.uid}>
                      <div className="flex items-center gap-2">
                        <Avatar className="h-5 w-5">
                          <AvatarImage src={u.photoURL || undefined} />
                          <AvatarFallback className="text-[10px]">{getUserInitials({ displayName: u.displayName })}</AvatarFallback>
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
                <SelectTrigger className="w-full h-10"><SelectValue placeholder="Select project" /></SelectTrigger>
                <SelectContent>
                  {projects.map(p => (
                    <SelectItem key={p._id || p.id} value={p.id || p._id}>
                      {p.githubRepoName ? `${p.githubRepoOwner}/${p.githubRepoName}` : p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {pivotMode === 'team' && (
              <Select value={selectedTeamId} onValueChange={setSelectedTeamId}>
                <SelectTrigger className="w-full h-10"><SelectValue placeholder="Select team" /></SelectTrigger>
                <SelectContent>
                  {teams.map(t => (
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

            <Button className="w-full" onClick={() => setPivotSheetOpen(false)}>Done</Button>
          </div>
        </SheetContent>
      </Sheet>

      <TaskDialog task={activeTask} users={users} onClose={() => setActiveTask(null)} onChanged={reload} />
      <NewTaskDialog
        open={newTaskOpen}
        onOpenChange={setNewTaskOpen}
        projects={projects}
        projectId={pivotMode === 'repo' ? selectedProjectId : undefined}
        assignedTo={pivotMode === 'user' ? currentUser?.uid : null}
        onCreated={reload}
      />
    </div>
  );
};

export default MobileTasks;
