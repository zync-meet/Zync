/**
 * @fileoverview MobileView.tsx
 * @module MobileView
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
import { lazyView } from '@/lib/lazy-view';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { ViewLoading } from '@/loading/ViewLoading';
import { useState, useEffect, Suspense } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { auth } from "@/lib/firebase";
import { onAuthStateChanged, User } from "firebase/auth";
import {
  LayoutDashboard,
  Folder,
  FolderKanban,
  CheckSquare,
  Users,
  Calendar,
  FileText,
  Video,
  Settings,
  Bell,
  MessageSquare,
  LogOut
} from "lucide-react";
import { Github } from '@/components/ui/GithubIcon';
import { signOutAndClearState } from "@/lib/auth-signout";
import { MobileLayout } from "@/components/layout/MobileLayout";
import { API_BASE_URL, getFullUrl } from "@/lib/utils";
import { useGitHubInstallation } from "@/hooks/use-github-installation";
import { useMe } from "@/hooks/useMe";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { WifiOff, RefreshCw } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { TaskLinkDialog } from "@/components/tasks/TaskLinkDialog";
import { usePresence } from "@/hooks/usePresence";
import { useUnreadChats } from "@/hooks/useChats";
import { directChatId } from "@/lib/chat";

const MobileActivityLogView = lazyView(() => import('@/components/views/mobile/MobileActivityLogView'));
const MobileDashboardView = lazyView(() => import('@/components/views/mobile/MobileDashboardView'));
const MobileTeamView = lazyView(() => import('@/components/views/mobile/MobileTeamView'));
const Workspace = lazyView(() => import('@/components/workspace/Workspace'));
const ProjectDetails = lazyView(() => import('@/pages/ProjectDetails'));
const ArchitectureView = lazyView(() => import('@/components/zlam/ArchitectureView'));
const MobileTasks = lazyView(() => import('@/components/views/mobile/MobileTasks'));
const MobileCalendar = lazyView(() => import('@/components/views/mobile/MobileCalendar'));
const NotesView = lazyView(() => import('@/components/notes/NotesView').then((module) => ({ default: module.NotesView })));
const MobileMeet = lazyView(() => import('@/components/views/mobile/MobileMeet'));
const SettingsView = lazyView(() => import('./SettingsView'));
const ChatScreen = lazyView(() => import('@/components/chat/ChatScreen').then((module) => ({ default: module.ChatScreen })));
const MyProjectsView = lazyView(() => import('./MyProjectsView'));

/** The address of each tab, so that links and the back button work. */
const TAB_PATHS: Record<string, string> = {
  Home: '/dashboard',
  'My Workspace': '/dashboard/workspace',
  'My Projects': '/dashboard/projects',
  Calendar: '/dashboard/calendar',
  Tasks: '/dashboard/tasks',
  Notes: '/dashboard/notes',
  Activity: '/dashboard/activity',
  People: '/dashboard/people',
  Meet: '/dashboard/meet',
  Settings: '/dashboard/settings',
  Messages: '/dashboard/chat',
};
const PROJECT_PATH = '/dashboard/workspace/project/';
const tabFor = (path: string) =>
  path.startsWith(PROJECT_PATH) ? 'My Workspace' : Object.keys(TAB_PATHS).find((tab) => TAB_PATHS[tab] === path);

const MobileView = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const activeTab = tabFor(location.pathname) || 'Home';
  const setActiveTab = (tab: string) => navigate(TAB_PATHS[tab] || '/dashboard');
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const { data: me, isError: userMeError, refetch: refetchMe } = useMe();
  const [usersList, setUsersList] = useState<any[]>([]);
  const userStatuses = usePresence(currentUser?.uid);
  const [openChatId, setOpenChatId] = useState<string | null>(null);
  const [activityLogs, setActivityLogs] = useState<any[]>([]);
  const [leaderTasks, setLeaderTasks] = useState<any[]>([]);
  const [teamTasks, setTeamTasks] = useState<any[]>([]);
  const [teamSessions, setTeamSessions] = useState<any[]>([]);
  const [ownedTeams, setOwnedTeams] = useState<any[]>([]);
  const [myTeams, setMyTeams] = useState<any[]>([]);
  const [elapsedTime, setElapsedTime] = useState("00:00:00");
  const [sessionStartTime, setSessionStartTime] = useState<Date | null>(null);
  const { toast } = useToast();
  useGitHubInstallation(currentUser?.uid);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user: any) => {
      setCurrentUser(user);
    });
    return () => unsubscribe();
  }, []);


  useEffect(() => {
    if (currentUser) {
      const fetchUsers = async () => {
        try {
          const token = await currentUser.getIdToken();
          const response = await fetch(`${API_BASE_URL}/api/users`, {
            headers: { Authorization: `Bearer ${token}` }
          });
          if (response.ok) {
            const data = await response.json();
            setUsersList(data);
          }
        } catch (error) {
          console.error("Error fetching users:", error);
        }
      };
      fetchUsers();
    }
  }, [currentUser]);

  // Links to one chat or one note, as notifications have.
  const params = new URLSearchParams(location.search);
  const linkedNoteId = params.get('note');
  const chatWith = params.get('with');
  const chatLink = params.get('chat');
  const unreadChats = useUnreadChats(!!currentUser);
  useEffect(() => {
    const target = chatLink || (chatWith && currentUser ? directChatId(currentUser.uid, chatWith) : null);
    if (target) { setOpenChatId(target); }
  }, [chatWith, chatLink, currentUser]);

  const buildActivityLogTasks = (projects: any[]) => {
    return projects.flatMap((project: any) =>
      (project.steps || []).flatMap((step: any) =>
        (step.tasks || []).map((task: any) => ({
          ...task,
          projectId: project._id || project.id,
          projectName: project.name,
          githubRepoName: project.githubRepoName,
          githubRepoOwner: project.githubRepoOwner,
          githubRepo: project.githubRepo,
          repoIds: project.githubRepoIds,
          projectOwnerId: project.ownerUid || project.ownerId,
        }))
      )
    );
  };

  const filterCommitCapableTasks = (tasks: any[], userId: string) => {
    return tasks.filter((task: any) => {
      const assignedTo = task?.assignedTo;
      const assignedUserIds = Array.isArray(task?.assignedUserIds) ? task.assignedUserIds : [];
      const hasRepoLink = Boolean(
        task?.githubRepoOwner ||
        task?.githubRepoName ||
        task?.githubRepo ||
        (Array.isArray(task?.repoIds) && task.repoIds.length > 0)
      );
      const hasCommitCode = Boolean(task?.commitCode);

      return hasRepoLink && hasCommitCode && (assignedTo === userId || assignedUserIds.includes(userId));
    });
  };

  useEffect(() => {
    const storedSession = localStorage.getItem("currentSession");
    if (!storedSession) { return; }
    try {
      const parsed = JSON.parse(storedSession);
      if (parsed?.startTime) {
        setSessionStartTime(new Date(parsed.startTime));
      }
    } catch {

    }
  }, []);

  useEffect(() => {
    if (!sessionStartTime) { return; }
    const timer = setInterval(() => {
      const now = new Date();
      const diff = Math.max(0, Math.floor((now.getTime() - sessionStartTime.getTime()) / 1000));
      const hours = Math.floor(diff / 3600).toString().padStart(2, "0");
      const minutes = Math.floor((diff % 3600) / 60).toString().padStart(2, "0");
      const seconds = (diff % 60).toString().padStart(2, "0");
      setElapsedTime(`${hours}:${minutes}:${seconds}`);
    }, 1000);

    return () => clearInterval(timer);
  }, [sessionStartTime]);

  useEffect(() => {
    if (activeTab !== "Activity" || !currentUser) { return; }

    let cancelled = false;
    const fetchActivityData = async () => {
      try {
        const token = await currentUser.getIdToken();
        const [sessionsRes, projectsRes] = await Promise.all([
          fetch(`${API_BASE_URL}/api/sessions/${currentUser.uid}`, { headers: { Authorization: `Bearer ${token}` } }),
          fetch(`${API_BASE_URL}/api/projects`, { headers: { Authorization: `Bearer ${token}` } }),
        ]);

        if (cancelled) { return; }

        if (sessionsRes.ok) {
          const logsData = await sessionsRes.json();
          setActivityLogs(Array.isArray(logsData) ? logsData : []);
        }

        if (projectsRes.ok) {
          const projects = await projectsRes.json();
          if (Array.isArray(projects)) {
            const allTasks = buildActivityLogTasks(projects);
            setTeamTasks(allTasks);
            const myTasks = filterCommitCapableTasks(allTasks, currentUser.uid);
            const receivedTasks = myTasks.filter(
              (task: any) => task.assignedBy !== currentUser.uid && task.createdBy !== currentUser.uid
            );
            setLeaderTasks(receivedTasks);
          }
        }

        // Fetch teams globally instead of here to fix visibility issues

        if (usersList.length > 0) {
          const teamSessionsRes = await fetch(`${API_BASE_URL}/api/sessions/batch`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify({ userIds: usersList.map((user) => user.uid) }),
          });
          if (!cancelled && teamSessionsRes.ok) {
            const sessions = await teamSessionsRes.json();
            setTeamSessions(Array.isArray(sessions) ? sessions : []);
          }
        }
      } catch (error) {
        if (!cancelled) {
          console.error("Failed to load mobile activity data:", error);
        }
      }
    };

    fetchActivityData();
    const intervalId = setInterval(fetchActivityData, 30000);
    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [activeTab, currentUser, usersList]);

  // Global fetch for teams so `canViewActivityLog` is accurate even when on other pages
  useEffect(() => {
    if (!currentUser) {
      return;
    }
    
    let cancelled = false;
    const fetchTeams = async () => {
      try {
        const token = await currentUser.getIdToken();
        const [ownedTeamsRes, myTeamsRes] = await Promise.all([
          fetch(`${API_BASE_URL}/api/teams/owned`, { headers: { Authorization: `Bearer ${token}` } }),
          fetch(`${API_BASE_URL}/api/teams/mine`, { headers: { Authorization: `Bearer ${token}` } }),
        ]);

        if (cancelled) {
          return;
        }

        if (ownedTeamsRes.ok) {
          const teams = await ownedTeamsRes.json();
          setOwnedTeams(Array.isArray(teams) ? teams : []);
        }
        
        if (myTeamsRes.ok) {
          const teams = await myTeamsRes.json();
          setMyTeams(Array.isArray(teams) ? teams : []);
        }
      } catch (err) {
        console.error('Failed to fetch mobile teams for activity log visibility:', err);
      }
    };

    fetchTeams();
    
    return () => {
      cancelled = true;
    };
  }, [currentUser]);

  const handleDeleteLog = async (logId: string) => {
    if (!currentUser) { return; }
    try {
      const token = await currentUser.getIdToken();
      const response = await fetch(`${API_BASE_URL}/api/sessions/${logId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.ok) {
        setActivityLogs((prev) => prev.filter((log) => log._id !== logId));
      } else {
        throw new Error("Failed to delete log");
      }
    } catch (error) {
      toast({ title: "Error", description: "Failed to delete log.", variant: "destructive" });
    }
  };

  const handleClearLogs = async () => {
    if (!currentUser) { return; }
    try {
      const token = await currentUser.getIdToken();
      const response = await fetch(`${API_BASE_URL}/api/sessions/user/${currentUser.uid}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.ok) {
        setActivityLogs([]);
      } else {
        throw new Error("Failed to clear logs");
      }
    } catch (error) {
      toast({ title: "Error", description: "Failed to clear logs.", variant: "destructive" });
    }
  };


  const drawerItems = [
    { id: 'My Workspace', label: 'My Workspace', icon: FolderKanban },
    { id: 'My Projects', label: 'My Projects', icon: Github },
    { id: 'Calendar', label: 'Calendar', icon: Calendar },
    { id: 'Notes', label: 'Notes', icon: FileText },
    { id: 'Messages', label: 'Messages', icon: MessageSquare },
    { id: 'Activity', label: 'Activity', icon: Bell },
    { id: 'Settings', label: 'Settings', icon: Settings },
  ];

  const renderContent = () => {
    switch (activeTab) {
      case "Home":
        return currentUser ? <MobileDashboardView currentUser={currentUser} /> : null;
      case "My Workspace":
        if (!currentUser) { return null; }
        if (!location.pathname.startsWith(PROJECT_PATH)) { return <Workspace />; }
        return location.pathname.endsWith('/architecture') ? <ArchitectureView /> : <ProjectDetails />;
      case "My Projects":
        return currentUser ? <MyProjectsView currentUser={currentUser} /> : null;
      case "Tasks":
        return currentUser ? <MobileTasks currentUser={currentUser} users={usersList} /> : null;
      case "Activity":
        return (
          <MobileActivityLogView
            activityLogs={activityLogs}
            tasks={leaderTasks}
            users={usersList}
            teamSessions={teamSessions}
            ownedTeams={ownedTeams}
            myTeams={myTeams}
            currentUserId={currentUser?.uid}
            currentUserProfile={
              currentUser
                ? {
                  displayName: currentUser.displayName || undefined,
                  email: currentUser.email || undefined,
                  photoURL: currentUser.photoURL || undefined,
                }
                : null
            }
            teamTasks={teamTasks}
            elapsedTime={elapsedTime}
            onClearLogs={handleClearLogs}
            onDeleteLog={handleDeleteLog}
          />
        );
      case "People":
        return (
          <MobileTeamView
            currentUser={currentUser}
            onChat={(user) => {
              setOpenChatId(currentUser ? directChatId(currentUser.uid, user.uid) : null);
              setActiveTab("Messages");
            }}
          />
        );
      case "Messages":
        return currentUser ? (
          <ChatScreen
            mobile
            currentUser={currentUser}
            users={usersList}
            userStatuses={userStatuses}
            chatId={openChatId}
            onOpenChat={setOpenChatId}
          />
        ) : null;
      case "Calendar":
        return <MobileCalendar currentUser={currentUser} />;
      case "Notes":
        return <NotesView phone user={currentUser ? { uid: currentUser.uid, displayName: currentUser.displayName || undefined, email: currentUser.email || undefined, photoURL: currentUser.photoURL || undefined } : null} users={usersList} initialNoteId={linkedNoteId} />;
      case "Meet":
        return <MobileMeet currentUser={currentUser} usersList={usersList} />;
      case "Settings":
        return <SettingsView />;
      default:
        return null;
    }
  };

  const DrawerContent = (
    <ScrollArea className="h-full py-2">
      <div className="space-y-1 px-2">
        <div className="px-3 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
          Menu
        </div>
        {drawerItems.map((item) => (
          <Button
            key={item.id}
            variant="ghost"
            className={`w-full justify-start gap-3 h-11 font-medium ${activeTab === item.id ? "bg-card/50 backdrop-blur-sm border border-border/10 text-foreground" : "text-muted-foreground hover:text-foreground"}`}
            onClick={() => setActiveTab(item.id)}
          >
            <item.icon className="h-5 w-5" />
            {item.label}
            {item.id === 'Messages' && unreadChats > 0 && (
              <span aria-label={`${unreadChats} unread messages`} className="ml-auto rounded-full bg-foreground px-1.5 text-[10px] font-semibold leading-5 text-background">
                {unreadChats > 99 ? '99+' : unreadChats}
              </span>
            )}
          </Button>
        ))}

        <div className="pt-4 border-t border-border/10 mt-4 px-1">
          <Button
            variant="ghost"
            className="w-full justify-start gap-3 h-11 font-medium text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={async () => {
              try {
                await signOutAndClearState(auth);
              } catch (err) {
                console.error('Sign out error:', err);
              } finally {
                window.location.href = '/login';
              }
            }}
          >
            <LogOut className="h-5 w-5 text-destructive" />
            Sign Out
          </Button>
        </div>
      </div>
    </ScrollArea>
  );

  return (
    <MobileLayout
      activeTab={activeTab}
      onTabChange={setActiveTab}
      onFabClick={
        activeTab === 'Notes'
          ? () => {
              const event = new CustomEvent('mobile-notes-new');
              window.dispatchEvent(event);
            }
          : activeTab === 'Tasks'
            ? () => window.dispatchEvent(new CustomEvent('mobile-task-new'))
            : () => navigate('/dashboard/workspace?action=create_project')
      }
      user={currentUser ? {
        displayName: me?.displayName || currentUser.displayName || undefined,
        email: currentUser.email || undefined,
        photoURL: getFullUrl(me?.photoURL || currentUser.photoURL) || undefined
      } : null}
      drawerContent={DrawerContent}
      rightHeaderAction={<NotificationBell uid={currentUser?.uid} />}
      headerTitle="Zync"
    >
      {userMeError && currentUser && (
        <div className="p-3 border-b border-border/10 bg-transparent shrink-0">
          <Alert className="border border-destructive/20 bg-card/50 backdrop-blur-md text-foreground rounded-xl">
            <WifiOff className="h-4 w-4 text-destructive" />
            <AlertTitle className="text-destructive text-sm">Can&apos;t reach the server</AlertTitle>
            <AlertDescription className="flex flex-col gap-2 text-xs text-muted-foreground">
              <span>We couldn&apos;t load your account data. Try again later or refresh the page.</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-fit gap-2"
                onClick={() => void refetchMe()}
              >
                <RefreshCw className="h-3 w-3" />
                Retry
              </Button>
            </AlertDescription>
          </Alert>
        </div>
      )}
      <ErrorBoundary where="phone" page={location.pathname}>
        <Suspense fallback={<ViewLoading />}>{renderContent()}</Suspense>
      </ErrorBoundary>
      <TaskLinkDialog currentUser={currentUser} users={usersList} />
    </MobileLayout>
  );
};

export default MobileView;
