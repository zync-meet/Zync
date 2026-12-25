import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, FolderKanban, User as UserIcon, Users as UsersIcon } from 'lucide-react';
import { LoadFailed } from '@/components/LoadFailed';
import { NewTaskDialog } from '@/components/tasks/NewTaskDialog';
import { NoTasks } from '@/components/tasks/NoTasks';
import { TaskBadges } from '@/components/tasks/TaskBadges';
import { TaskDialog } from '@/components/tasks/TaskDialog';
import { givenBy, TaskList } from '@/components/tasks/TaskList';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { TeamLogoDisplay } from '@/components/ui/TeamLogoDisplay';
import { PivotMode, useTaskBoard } from '@/hooks/use-task-board';
import { TASK_COLUMNS, TaskItem, taskKey } from '@/lib/tasks';
import { cn, getUserInitials } from '@/lib/utils';
import { ViewLoading } from '@/loading/ViewLoading';

type ViewMode = 'list' | 'board' | 'assigned';

interface MobileTasksProps {
  currentUser: any;
  users?: any[];
}

const MobileTasks = ({ currentUser, users = [] }: MobileTasksProps) => {
  const {
    loading, error, busy, reload, projects, teams, allTasks: everyTask, tasks: allTasks, userOptions, pivotMode, setPivotMode,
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

  const given = givenBy(currentUser?.uid, everyTask);

  const pivotLabel = pivotMode === 'user'
    ? userOptions.find(u => u.uid === selectedUserId)?.displayName || 'Choose a person'
    : pivotMode === 'repo'
    ? projects.find(p => (p.id || p._id) === selectedProjectId)?.name || 'Choose a project'
    : teams.find(t => (t._id || t.id) === selectedTeamId)?.name || 'Choose a team';

  if (loading) {return <ViewLoading />;}
  if (error) {return <LoadFailed error={error} busy={busy} onRetry={reload} />;}
  if (!projects.length) {return <NoTasks hasProjects={false} title="" hint="" />;}

  return (
    <div className="flex flex-col h-full">
      {/* Header with view toggle + pivot selector */}
      <div className="px-4 py-3 shrink-0 space-y-2 border-b border-border/10">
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
            {pivotMode === 'repo' && <FolderKanban className="w-4 h-4 text-muted-foreground" />}
            {pivotMode === 'team' && <UsersIcon className="w-4 h-4 text-muted-foreground" />}
            <span className="truncate">{pivotLabel}</span>
          </span>
          <ChevronDown className="w-4 h-4 text-muted-foreground" />
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-hidden">
        {viewMode === 'assigned' ? (
          <div className="h-full overflow-y-auto px-4 py-3">
            {given.length > 0 ? (
              <TaskList withPerson tasks={given} users={users} onChanged={reload} />
            ) : (
              <NoTasks hasProjects title="You gave no tasks to others" hint="Choose a person in a task, and it appears here." />
            )}
          </div>
        ) : allTasks.length === 0 ? (
          <NoTasks
            hasProjects
            title="No tasks"
            hint={{ user: 'This person has no tasks.', repo: 'This project has no tasks yet.', team: 'Nobody in this team has a task.' }[pivotMode]}
            onAdd={() => setNewTaskOpen(true)}
          />
        ) : viewMode === 'list' ? (
          <div className="h-full overflow-y-auto px-4 py-3">
            <TaskList withPerson={pivotMode !== 'user'} tasks={allTasks} users={users} onChanged={reload} />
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
            <h2 className="font-semibold text-lg">Show tasks of</h2>
          </div>
          <div className="p-4 space-y-4">
            {/* Pivot mode */}
            <div className="flex gap-2">
              {[
                { mode: 'user' as PivotMode, label: 'Person', icon: UserIcon },
                { mode: 'repo' as PivotMode, label: 'Project', icon: FolderKanban },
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
                <SelectTrigger className="w-full h-10"><SelectValue placeholder="Choose a person" /></SelectTrigger>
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
                <SelectTrigger className="w-full h-10"><SelectValue placeholder="Choose a project" /></SelectTrigger>
                <SelectContent>
                  {projects.map(p => (
                    <SelectItem key={p._id || p.id} value={p.id || p._id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {pivotMode === 'team' && (
              <Select value={selectedTeamId} onValueChange={setSelectedTeamId}>
                <SelectTrigger className="w-full h-10"><SelectValue placeholder="Choose a team" /></SelectTrigger>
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
