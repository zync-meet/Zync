/**
 * @fileoverview TasksView.tsx
 * @module TasksView
 *
 * ============================================================================
 * ZYNC ENTERPRISE ARCHITECTURE DOCUMENTATION
 * ============================================================================
 *
 * 1. ARCHITECTURAL CONTEXT
 * ----------------------------------------------------------------------------
 * This module is a critical component of the Zync platform's Client-Side Presentation & Logic Layer.
 * It is designed to operate within a highly scalable, distributed micro-services
 * or monolithic-hybrid architecture. The logic contained within this file has 
 * been strictly organized to adhere to SOLID principles, ensuring maintainability,
 * scalability, and ease of testing.
 *
 * 2. SECURITY CONSIDERATIONS
 * ----------------------------------------------------------------------------
 * - Data Sanitization: All inputs processed by this module must be sanitized
 *   to prevent Cross-Site Scripting (XSS) and SQL/NoSQL Injection attacks.
 * - Authentication: If this module handles sensitive user data, it assumes
 *   that the calling context has already verified the user's JWT or session token.
 * - Rate Limiting: High-frequency operations triggered by this file should be
 *   subject to API rate limiting to prevent Denial of Service (DoS) attacks.
 * - PII Handling: Personally Identifiable Information (PII) must never be
 *   logged in plaintext by this module.
 *
 * 3. PERFORMANCE & OPTIMIZATION
 * ----------------------------------------------------------------------------
 * - Time Complexity: Operations within this file are optimized for O(1) or O(n)
 *   where possible. Nested iterations should be strictly reviewed.
 * - Memory Management: Variables and closures should be properly scoped to 
 *   prevent memory leaks, especially in long-running Node.js processes or
 *   React component lifecycles.
 * - Caching: Redundant data fetching or heavy computations should leverage
 *   Redis (backend) or React Query / local state (frontend) caching mechanisms.
 *
 * 4. TESTING GUIDELINES
 * ----------------------------------------------------------------------------
 * - Unit Tests: Every exported function or component in this file must have 
 *   accompanying unit tests covering at least 90% of the code paths.
 * - Mocking: External dependencies (APIs, databases, third-party libraries)
 *   must be mocked using Jest to ensure deterministic test results.
 * - Integration: This module should be tested in conjunction with its immediate
 *   dependencies to verify data flow integrity.
 *
 * 5. ERROR HANDLING STRATEGY
 * ----------------------------------------------------------------------------
 * - Graceful Degradation: If a non-critical subsystem fails, this module should
 *   catch the error and fallback to a safe default state rather than crashing.
 * - Logging: All unhandled exceptions must be logged to the central monitoring
 *   system (e.g., Sentry, Datadog) with full stack traces and context.
 * - User Feedback: Frontend components must provide clear, localized error
 *   messages to the user without exposing sensitive technical details.
 *
 * 6. STATE MANAGEMENT (FRONTEND SPECIFIC)
 * ----------------------------------------------------------------------------
 * - If this is a React component, avoid prop drilling by leveraging Context API
 *   or global state stores (Zustand/Redux) for deeply nested state.
 * - Side effects (useEffect) must carefully manage their dependency arrays to
 *   prevent infinite render loops.
 *
 * 7. DATABASE INTERACTIONS (BACKEND SPECIFIC)
 * ----------------------------------------------------------------------------
 * - Queries must be indexed and optimized. Avoid N+1 query problems by using
 *   Prisma's include/select capabilities effectively.
 * - Database transactions should be used for all multi-step write operations
 *   to ensure ACID compliance and data consistency.
 *
 * ============================================================================
 * @author Chitkul Lakshya <consolemaster.app@gmail.com>
 * @copyright Copyright (c) 2026 Zync Meet. All rights reserved.
 * @license AGPL-3.0-only
 * ============================================================================
 */
import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { fetchProjects, Project } from '@/api/projects';
import { Terminal, Layout, ExternalLink, Inbox, Plus } from 'lucide-react';
import { Github } from '@/components/ui/GithubIcon';;
import { ScrollArea } from '@/components/ui/scroll-area';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { API_BASE_URL } from '@/lib/utils';
import { auth } from '@/lib/firebase';
import { GitCommandsDrawer } from './GitCommandsDrawer';
import { format } from 'date-fns';
import { useNavigate } from 'react-router-dom';
import { NewTaskDialog } from '@/components/tasks/NewTaskDialog';
import { TaskBadges } from '@/components/tasks/TaskBadges';
import { TaskDialog } from '@/components/tasks/TaskDialog';
import { byOrder, flattenTasks, TaskItem, taskKey } from '@/lib/tasks';
import { useTaskUpdates } from '@/hooks/use-task-updates';

interface TasksViewProps {
  currentUser: any;
  users?: any[];
}

export type FlattenedTask = TaskItem;

interface ProjectGroup {
  projectId: string;
  projectName: string;
  tasks: FlattenedTask[];
}

const TasksView = ({ currentUser, users = [] }: TasksViewProps) => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [groupedTasks, setGroupedTasks] = useState<ProjectGroup[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);

  const [openTask, setOpenTask] = useState<TaskItem | null>(null);
  const [newTaskOpen, setNewTaskOpen] = useState(false);
  const [isGitDrawerOpen, setIsGitDrawerOpen] = useState(false);
  const [selectedGitTask, setSelectedGitTask] = useState<FlattenedTask | null>(null);

  const { toast } = useToast();

  const loadTasks = async () => {
    if (!currentUser?.uid) {
      return;
    }
    try {
      const fetchedProjects = await fetchProjects();
      const groups: Record<string, ProjectGroup> = {};
      flattenTasks(fetchedProjects)
        .filter((task) => task.assignedTo === currentUser.uid)
        .sort(byOrder)
        .forEach((task) => {
          groups[task.projectId] ||= { projectId: task.projectId, projectName: task.projectName, tasks: [] };
          groups[task.projectId].tasks.push(task);
        });

      const sortedGroups = Object.values(groups).sort((a, b) =>
        a.projectName.localeCompare(b.projectName)
      );
      setGroupedTasks(sortedGroups);
      setProjects(fetchedProjects);
    } catch (error) {
      console.error('Failed to fetch tasks', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (currentUser) {
      loadTasks();
    } else {
      setLoading(false);
    }
  }, [currentUser]);


  const loadTasksRef = useRef(loadTasks);
  loadTasksRef.current = loadTasks;

  const projectIds = useMemo(
    () => projects.map((p) => p.id || p._id).filter((id): id is string => Boolean(id)),
    [projects]
  );

  useTaskUpdates({
    userId: currentUser?.uid,
    projectIds,
    onTaskChange: useCallback(() => {
      loadTasksRef.current();
    }, []),
  });

  const markTaskActive = async (task: FlattenedTask) => {
    if (task.status !== 'Ready') {
      return;
    }

    try {
      const projectId = task.projectId;
      const stepId = task.stepId;
      const taskId = task._id || task.id;
      if (!projectId || !stepId || !taskId) {
        throw new Error('Task identifiers are missing');
      }

      const token = await auth.currentUser?.getIdToken();
      const response = await fetch(
        `${API_BASE_URL}/api/projects/${projectId}/steps/${stepId}/tasks/${taskId}`,
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ status: 'Active' }),
        }
      );

      if (!response.ok) {
        const errBody = await response.json().catch(() => ({}));
        throw new Error(errBody?.message || 'Failed to mark task active');
      }

      await loadTasks();
    } catch (error) {
      console.error('Failed to mark task active', error);
      toast({
        title: 'Update Failed',
        description: 'Could not move task to Active.',
        variant: 'destructive',
      });
    }
  };

  const handleOpenGitHelper = async (task: FlattenedTask) => {
    await markTaskActive(task);
    setSelectedGitTask(task);
    setIsGitDrawerOpen(true);
  };

  const handleOpenArchitecture = async (task: FlattenedTask) => {
    await markTaskActive(task);
    navigate(`/dashboard/workspace/project/${task.projectId}`, {
      state: { from: '/dashboard/tasks' },
    });
  };

  const handleOpenRepository = async (task: FlattenedTask) => {
    await markTaskActive(task);
    window.open(`https://github.com/${task.githubRepoOwner}/${task.githubRepoName}`, '_blank');
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'Done': return 'bg-emerald-500';
      case 'PR Raised': return 'bg-purple-500';
      case 'In Progress': return 'bg-amber-500';
      case 'Active': return 'bg-sky-500';
      default: return 'bg-muted-foreground';
    }
  };

  const getStatusLabel = (status: string) => {
    switch (status) {
      case 'Done': return 'Done';
      case 'PR Raised': return 'PR Raised';
      case 'In Progress': return 'In Progress';
      case 'Active': return 'Active';
      default: return 'Ready';
    }
  };

  const taskStats = useMemo(() => {
    const allTasks = groupedTasks.flatMap((g) => g.tasks);
    return {
      total: allTasks.length,
      ready: allTasks.filter((t) => t.status === 'Ready').length,
      active: allTasks.filter((t) => t.status === 'Active').length,
      inProgress: allTasks.filter((t) => t.status === 'In Progress').length,
      done: allTasks.filter((t) => t.status === 'Done').length,
      projectCount: groupedTasks.length,
    };
  }, [groupedTasks]);

  if (loading) {
    return (
      <div className="p-6 text-sm text-muted-foreground flex items-center justify-center h-full">
        Loading tasks...
      </div>
    );
  }
  return (
    <div className="max-w-7xl mx-auto w-full p-6 md:p-8 space-y-8 h-full flex flex-col overflow-hidden bg-transparent">
      <div className="mb-8 flex items-start justify-between shrink-0">
        <div>
          <p className="text-sm text-muted-foreground mt-1">
            Your assigned work across all projects
          </p>
        </div>
        <Button size="sm" className="gap-1.5" onClick={() => setNewTaskOpen(true)}>
          <Plus className="w-4 h-4" /> New task
        </Button>
      </div>

      {groupedTasks.length === 0 ? (
        <div className="flex flex-col items-center justify-center flex-1 text-center px-4">
          <div className="w-20 h-20 rounded-2xl bg-card/50 border border-border/10 backdrop-blur-xl flex items-center justify-center mb-6 backdrop-blur-md">
            <Inbox className="w-9 h-9 text-muted-foreground/60" strokeWidth={1.5} />
          </div>
          <h3 className="text-xl font-semibold text-foreground">All caught up!</h3>
          <p className="text-sm text-muted-foreground mt-2 max-w-sm leading-relaxed">
            You have no tasks assigned at the moment. Create one, or wait until someone assigns
            you work. It will appear here.
          </p>
        </div>
      ) : (
        <ScrollArea className="flex-1">
          <div className="space-y-10 pb-20 max-w-4xl">
            {groupedTasks.map((group) => (
              <section key={group.projectId}>
                <div className="flex items-center gap-3 mb-4">
                  <h3 className="text-base font-medium text-foreground">{group.projectName}</h3>
                  <span className="text-[11px] font-medium text-muted-foreground bg-card/50 px-2 py-0.5 rounded-full tabular-nums border border-border/10 backdrop-blur-md">
                    {group.tasks.length}
                  </span>
                  <div className="flex-1 h-px bg-border/40" />
                </div>

                <div className="space-y-3">
                  {group.tasks.map((task) => (
                    <div
                      key={task.id}
                      className="bg-card/50 border border-border/10 rounded-2xl p-4 transition-all duration-200 hover:border-border/30 hover:bg-card/80 backdrop-blur-xl"
                    >
                      <div className="flex items-start gap-3 mb-4">
                        <div
                          className={`w-2.5 h-2.5 rounded-full mt-1.5 shrink-0 ${getStatusColor(task.status)}`}
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setOpenTask(task)}
                              className={`text-left text-[15px] font-medium leading-snug hover:underline ${task.status === 'Done' ? 'line-through text-muted-foreground' : ''}`}
                            >
                              {task.title}
                            </button>
                          </div>

                          <div className="flex items-center gap-2 mt-1.5 text-xs text-muted-foreground flex-wrap">
                            {taskKey(task) && <span className="font-medium">{taskKey(task)}</span>}
                            <span className="px-1.5 py-0.5 rounded bg-card/50 border border-border/10 text-muted-foreground backdrop-blur-sm">
                              {task.stepName}
                            </span>
                            <span className="text-muted-foreground/30">·</span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-xs ${
                                task.status === 'Done'
                                  ? 'bg-emerald-500/20 text-emerald-400'
                                  : task.status === 'PR Raised'
                                    ? 'bg-purple-500/20 text-purple-400'
                                    : task.status === 'In Progress'
                                      ? 'bg-amber-500/20 text-amber-400'
                                      : task.status === 'Active'
                                        ? 'bg-sky-500/20 text-sky-400'
                                        : 'bg-accent text-accent-foreground'
                              }`}
                            >
                              {getStatusLabel(task.status)}
                            </span>
                            {task.createdAt && (
                              <>
                                <span className="text-muted-foreground/30">·</span>
                                <span className="tabular-nums">
                                  {format(new Date(task.createdAt), 'MMM d')}
                                </span>
                              </>
                            )}
                          </div>
                          <TaskBadges task={task} className="mt-2" />
                        </div>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 gap-2 text-xs border-border/10 bg-card/50 hover:bg-card/80 backdrop-blur-md"
                          onClick={() => handleOpenGitHelper(task)}
                        >
                          <Terminal className="w-3.5 h-3.5" />
                          Git Commands
                        </Button>

                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 gap-2 text-xs border-border/10 bg-card/50 hover:bg-card/80 backdrop-blur-md"
                          onClick={() => handleOpenArchitecture(task)}
                        >
                          <Layout className="w-3.5 h-3.5" />
                          Architecture
                        </Button>

                        {task.githubRepoName && task.githubRepoOwner && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 gap-2 text-xs border-border/10 bg-card/50 hover:bg-card/80 backdrop-blur-md"
                            onClick={() => handleOpenRepository(task)}
                          >
                            <Github className="w-3.5 h-3.5" />
                            Repository
                            <ExternalLink className="w-3 h-3 text-muted-foreground" />
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))}

            <div className="pt-8 border-t border-border/10">
              <div className="flex items-center gap-6 text-xs text-muted-foreground">
                <span>{taskStats.total} total</span>
                <span className="text-muted-foreground/30">·</span>
                <span className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                  {taskStats.inProgress} in progress
                </span>
                <span className="text-muted-foreground/30">·</span>
                <span className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  {taskStats.done} done
                </span>
              </div>
            </div>
          </div>
        </ScrollArea>
      )}

      <TaskDialog task={openTask} users={users} onClose={() => setOpenTask(null)} onChanged={loadTasks} />
      <NewTaskDialog
        open={newTaskOpen}
        onOpenChange={setNewTaskOpen}
        projects={projects}
        assignedTo={currentUser?.uid}
        onCreated={loadTasks}
      />
      <GitCommandsDrawer
        open={isGitDrawerOpen}
        onOpenChange={setIsGitDrawerOpen}
        task={selectedGitTask}
        project={
          selectedGitTask
            ? {
                githubRepoOwner: selectedGitTask.githubRepoOwner,
                githubRepoName: selectedGitTask.githubRepoName,
              }
            : null
        }
      />
    </div>
  );
};

export default TasksView;
