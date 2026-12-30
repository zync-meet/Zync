import { lazyView } from '@/lib/lazy-view';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { ConfirmEmailBar } from '@/components/auth/ConfirmEmailBar';
import { ViewLoading } from '@/loading/ViewLoading';
import { useState, useEffect, useRef, useCallback, Suspense } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Plus,
  Home,
  FolderKanban,
  Calendar,
  CheckSquare,
  FileText,
  Clock,
  Users,
  Settings,
  MoreHorizontal,
  Video,
  LogOut,
  WifiOff,
  RefreshCw,
  Star,
  PanelLeft,
} from 'lucide-react';
import { Github } from '@/components/ui/GithubIcon';
import { getUserName, getUserInitials, pickUserForDisplay } from '@/lib/utils';
import { NotificationBell } from '@/components/notifications/NotificationBell';
import { TaskLinkDialog } from '@/components/tasks/TaskLinkDialog';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';

import { useNavigate, useLocation } from 'react-router-dom';
import { auth } from '@/lib/firebase';
import { onAuthStateChanged, User } from 'firebase/auth';
import { signOutAndClearState } from '@/lib/auth-signout';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

import { useUnreadChats } from '@/hooks/useChats';
import { directChatId } from '@/lib/chat';
import { usePresence } from '@/hooks/usePresence';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { useSectionTransitionLoader } from '@/loading/useSectionTransitionLoader';

import { useGitHubInstallation } from '@/hooks/use-github-installation';
import { useQueryClient } from '@tanstack/react-query';
import { useActiveToday } from '@/hooks/useActivity';
import { formatDuration } from '@/lib/duration';
import { useContacts } from '@/hooks/useTeams';
import { useMe } from '@/hooks/useMe';
import { useTaskUpdates } from '@/hooks/use-task-updates';

const NotesView = lazyView(() => import('@/components/notes/NotesView').then((module) => ({ default: module.NotesView })));
const TasksView = lazyView(() => import('./TasksView'));
const TaskBoardView = lazyView(() => import('./TaskBoardView'));
const ActivityView = lazyView(() => import('./ActivityView'));
const Workspace = lazyView(() => import('@/components/workspace/Workspace'));
const SettingsView = lazyView(() => import('./SettingsView'));
const DesignView = lazyView(() => import('./DesignView'));
const RepositoriesView = lazyView(() => import('./RepositoriesView'));
const CalendarView = lazyView(() => import('./CalendarView'));
const DashboardView = lazyView(() => import('./DashboardView'));
const PeopleView = lazyView(() => import('./PeopleView'));
const ChatScreen = lazyView(() => import('@/components/chat/ChatScreen').then((module) => ({ default: module.ChatScreen })));
const ProjectDetails = lazyView(() => import('@/pages/ProjectDetails'));
const MeetView = lazyView(() => import('./MeetView'));
const ArchitectureView = lazyView(() => import('@/components/zlam/ArchitectureView'));

const DesktopView = ({ isPreview = false }: { isPreview?: boolean }) => {
  const [mounted, setMounted] = useState(false);
  const [isExiting, setIsExiting] = useState(false);

  const {
    data: userData,
    isLoading: userLoading,
    isError: userMeError,
    refetch: refetchMe,
  } = useMe();

  useEffect(() => {
    setMounted(true);
  }, []);

  const [activeSection, setActiveSection] = useState(() => {
    if (isPreview) {
      return 'Dashboard';
    }
    return localStorage.getItem('ZYNC-active-section') || 'Dashboard';
  });
  const { beginTransition, showCompactSpinner } = useSectionTransitionLoader('desktop');

  const [tasksSubView, setTasksSubView] = useState<'My Tasks' | 'Task Board' | 'Assigned Tasks'>(() => {
    if (isPreview) {
      return 'My Tasks';
    }
    const stored = localStorage.getItem('ZYNC-tasks-sub-view');
    return stored === 'Task Board' ? 'Task Board' : stored === 'Assigned Tasks' ? 'Assigned Tasks' : 'My Tasks';
  });

  useEffect(() => {
    if (!isPreview) {
      localStorage.setItem('ZYNC-tasks-sub-view', tasksSubView);
    }
  }, [tasksSubView, isPreview]);

  const [isCollapsed, setIsCollapsed] = useState(false);
  const usersList = useContacts(!isPreview);

  const toggleSidebar = () => {
    setIsCollapsed(prev => !prev);
  };

  useEffect(() => {
    if (!isPreview) {
      localStorage.setItem('ZYNC-active-section', activeSection);
    }
  }, [activeSection, isPreview]);

  const navigate = useNavigate();
  const location = useLocation();
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const tokenRef = useRef<string | null>(null);

  useEffect(() => {
    if (currentUser) {
      currentUser.getIdToken().then((t) => (tokenRef.current = t));
    }
  }, [currentUser]);

  const [openChatId, setOpenChatId] = useState<string | null>(null);
  const unreadChats = useUnreadChats(!!currentUser && !isPreview);

  useEffect(() => {
    const handleOpenChat = (e: Event) => {
      const customEvent = e as CustomEvent;

      if (activeSection !== 'Chat') {
        beginTransition(`${activeSection}->Chat`);
      }

      setActiveSection('Chat');

      if (location.pathname !== '/dashboard/chat') {
        navigate('/dashboard/chat');
      }

      if (customEvent.detail?.uid && currentUser) {
        setOpenChatId(directChatId(currentUser.uid, customEvent.detail.uid));
      }
    };

    window.addEventListener('ZYNC-open-chat', handleOpenChat);
    return () => window.removeEventListener('ZYNC-open-chat', handleOpenChat);
  }, [activeSection, beginTransition, currentUser, location.pathname, navigate]);

const pathToSection: Record<string, string> = {
    '/dashboard': 'Dashboard',
    '/dashboard/home': 'Dashboard',
    '/dashboard/workspace': 'Projects',
    '/dashboard/projects': 'Repositories',
    '/dashboard/calendar': 'Calendar',
    '/dashboard/design': 'Design',
    '/dashboard/tasks': 'Tasks',
    '/dashboard/notes': 'Notes',
    '/dashboard/activity': 'Activity log',
    '/dashboard/people': 'People',
    '/dashboard/meet': 'Meet',
    '/dashboard/settings': 'Settings',
    '/dashboard/chat': 'Chat',
  };

const sectionToPath: Record<string, string> = {
    Dashboard: '/dashboard',
    'Projects': '/dashboard/workspace',
    'Repositories': '/dashboard/projects',
    Calendar: '/dashboard/calendar',
    Design: '/dashboard/design',
    Tasks: '/dashboard/tasks',
    Notes: '/dashboard/notes',
    'Activity log': '/dashboard/activity',
    People: '/dashboard/people',
    Meet: '/dashboard/meet',
    Settings: '/dashboard/settings',
    Chat: '/dashboard/chat',
  };

  useEffect(() => {
    const section = location.pathname.startsWith('/dashboard/workspace/project/')
      ? 'Projects'
      : pathToSection[location.pathname];
    if (section && section !== activeSection) {
      setActiveSection(section);
    }
  }, [location.pathname]);

  const handleSectionChange = (section: string) => {
    if (section !== activeSection) {
      beginTransition(`${activeSection}->${section}`);
    }

    setIsExiting(false);
    setActiveSection(section);
    const path = sectionToPath[section];
    if (path && location.pathname !== path) {
      navigate(path);
    }
  };

  useGitHubInstallation(currentUser?.uid);

  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  // Stable callback: NotesLayout calls this once the deep-link note has been
  // opened, so we clear the id and it isn't re-selected on later visits.
  const handleInitialNoteConsumed = useCallback(() => {
    setActiveNoteId(null);
  }, []);

  // One-time deep link from a shared note: /dashboard/notes?note=<noteId>.
  // Opens the Notes section on that note, then clears the param so the note
  // isn't re-selected on subsequent navigation.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const noteId = params.get('note');
    if (noteId && location.pathname.startsWith('/dashboard/notes')) {
      setActiveNoteId(noteId);
      params.delete('note');
      const qs = params.toString();
      navigate(`/dashboard/notes${qs ? `?${qs}` : ''}`, { replace: true });
    }
  }, [location.pathname, location.search, navigate]);

  // Links to one chat, as notifications have: ?with=<uid> or ?chat=<chat id>.
  useEffect(() => {
    const link = new URLSearchParams(location.search);
    const person = link.get('with');
    const target = link.get('chat') || (person && currentUser ? directChatId(currentUser.uid, person) : null);
    if (target && currentUser) {
      setOpenChatId(target);
      navigate('/dashboard/chat', { replace: true });
    }
  }, [location.search, currentUser, navigate]);

  const userStatuses = usePresence(currentUser?.uid);
  const queryClient = useQueryClient();
  const activeToday = useActiveToday(isPreview ? undefined : currentUser?.uid);

  useTaskUpdates({
    userId: currentUser?.uid,
    onTaskChange: () => queryClient.invalidateQueries({ queryKey: ['activity'] }),
  });

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user: any) => {
      setCurrentUser(user);
    });

    return () => unsubscribe();
  }, [isPreview]);

  const sidebarItems = [
    { icon: Home, label: 'Dashboard', active: activeSection === 'Dashboard' },
    {
      icon: FolderKanban,
      label: 'Projects',
      active: activeSection === 'Projects',
      children: [{ label: 'Roadmap' }],
    },
    { icon: Calendar, label: 'Calendar', active: activeSection === 'Calendar' },
    { icon: Star, label: 'Design', active: activeSection === 'Design' },
    { icon: Github, label: 'Repositories', active: activeSection === 'Repositories' },
    { icon: CheckSquare, label: 'Tasks', active: activeSection === 'Tasks' },
    { icon: FileText, label: 'Notes', active: activeSection === 'Notes' },
    { icon: Clock, label: 'Activity log', active: activeSection === 'Activity log' },
    { icon: Users, label: 'People', active: activeSection === 'People' },
    { icon: Video, label: 'Meet', active: activeSection === 'Meet' },
    { icon: Settings, label: 'Settings', active: activeSection === 'Settings' },
  ];

  const mockUsers = [
    {
      _id: 1,
      displayName: 'Oliver Campbell',
      email: 'oliver@zync-meet.vercel.app',
      status: 'online',
      avatar: 'OC',
    },
    {
      _id: 2,
      displayName: 'Sarah Chen',
      email: 'sarah@zync-meet.vercel.app',
      status: 'online',
      avatar: 'SC',
    },
    {
      _id: 3,
      displayName: 'Mike Wilson',
      email: 'mike@zync-meet.vercel.app',
      status: 'offline',
      avatar: 'MW',
    },
    {
      _id: 4,
      displayName: 'Emily Davis',
      email: 'emily@zync-meet.vercel.app',
      status: 'away',
      avatar: 'ED',
    },
  ];

  const displayUsers = isPreview
    ? mockUsers
    : usersList.filter((user) => user.uid !== currentUser?.uid);

  const handleChat = (user: any) => {
    setOpenChatId(currentUser ? directChatId(currentUser.uid, user.uid) : null);
    handleSectionChange('Chat');
  };

  const renderActiveView = () => {
    switch (activeSection) {
      case 'Dashboard':
        return <DashboardView currentUser={currentUser} />;

      case 'Projects':
        if (location.pathname.startsWith('/dashboard/workspace/project/')) {
          if (location.pathname.endsWith('/architecture')) {
            return <ArchitectureView />;
          }
          return <ProjectDetails />;
        }
        return <Workspace />;

      case 'Repositories':
        return <RepositoriesView />;

      case 'Calendar':
        return <CalendarView currentUser={currentUser} />;

      case 'Chat':
        return currentUser ? (
          <ChatScreen
            currentUser={currentUser}
            users={displayUsers}
            userStatuses={userStatuses}
            chatId={openChatId}
            onOpenChat={setOpenChatId}
          />
        ) : null;

      case 'People':
        return (
          <PeopleView
            userStatuses={userStatuses}
            onChat={handleChat}
            onMessages={() => handleSectionChange('Chat')}
            quickChat
          />
        );

      case 'Activity log':
        return currentUser ? <ActivityView uid={currentUser.uid} /> : null;

      case 'Meet':
        return (
          <MeetView uid={currentUser?.uid} users={usersList} />
        );

      case 'Design':
        return <DesignView />;

      case 'Tasks':
        return tasksSubView === 'Task Board' ? (
          <TaskBoardView currentUser={currentUser} users={usersList} />
        ) : tasksSubView === 'Assigned Tasks' ? (
          <TasksView given currentUser={currentUser} users={usersList} />
        ) : (
          <TasksView currentUser={currentUser} users={usersList} />
        );

      case 'Notes':
        return (
          <NotesView
            user={
              currentUser
                ? {
                  uid: currentUser.uid,
                  displayName: currentUser.displayName || undefined,
                  email: currentUser.email || undefined,
                  photoURL: currentUser.photoURL || undefined,
                }
                : null
            }
            users={usersList}
            initialNoteId={activeNoteId}
            onInitialNoteConsumed={handleInitialNoteConsumed}
          />
        );

      case 'Settings':
        return <SettingsView />;

      default:
        return null;
    }
  };
  // The demo on the landing page is only a part of that page.
  const Main = isPreview ? 'div' : 'main';
  const Title = isPreview ? 'p' : 'h1';

  return (
    <div className="h-screen w-full flex flex-col overflow-hidden bg-sidebar">
      {!isPreview && (
        <a href="#main-content" className="sr-only z-50 rounded-lg bg-foreground px-4 py-2 text-sm text-background focus:not-sr-only focus:absolute focus:left-2 focus:top-2">
          Skip to the content
        </a>
      )}
      <ConfirmEmailBar />

      <div className="relative z-[1] flex min-h-0 flex-1 w-full bg-sidebar overflow-hidden">
        {/* Sidebar Panel - The Base Tray */}
        <div
          className={cn(
            'relative bg-transparent flex flex-col transition-all duration-300 ease-in-out h-full shrink-0 border-none select-none z-10 overflow-hidden',
            isCollapsed ? 'w-[76px]' : 'w-[260px]'
          )}
        >
          {/* Sidebar Content */}
          <div
            className="flex flex-col h-full w-full"
          >
            <div
              className={cn(
                'p-4 flex items-center gap-2',
                isCollapsed ? 'justify-center p-2 mb-4' : 'mb-2'
              )}
            >
              {mounted ? (
                <>
                  <img
                    src="/zync-white.webp"
                    alt="Logo"
                    className="h-9 w-auto object-contain block dark:hidden"
                  />
                  <img
                    src="/zync-dark.webp"
                    alt="Logo"
                    className="h-9 w-auto object-contain hidden dark:block"
                  />
                </>
              ) : (
                <div className="w-8 h-8 bg-foreground rounded-xl" />
              )}
              {!isCollapsed && (
                <span className="font-bold text-lg text-sidebar-foreground tracking-wide">
                  Zync
                </span>
              )}
            </div>

            <nav aria-label="Sections" className="flex-1 overflow-y-auto px-2 space-y-1">
              {/* Create New Project Button */}
              <div className="mb-6 px-1">
                <Button
                  className={cn(
                    'w-full bg-foreground text-background hover:bg-foreground/90 transition-colors font-medium rounded-xl',
                    isCollapsed ? 'px-0 justify-center' : 'justify-start gap-2'
                  )}
                  aria-label="New Project"
                  onClick={() => navigate('/dashboard/workspace?action=create_project')}
                >
                  <Plus className="w-5 h-5" />
                  {!isCollapsed && 'New Project'}
                </Button>
              </div>

              {sidebarItems.map((item, index) => (
                <div key={index}>
                  <Button
                    variant="ghost"
                    className={cn(
                      'w-full rounded-lg transition-all duration-200',
                      item.active
                        ? 'bg-sidebar-accent text-sidebar-foreground'
                        : 'text-sidebar-foreground/80 hover:text-sidebar-foreground hover:bg-sidebar-accent/50',
                      isCollapsed ? 'justify-center px-0 py-3' : 'justify-start gap-3 py-2 px-3'
                    )}
                    aria-current={item.active ? 'page' : undefined}
                    title={isCollapsed ? item.label : undefined}
                    onClick={() => handleSectionChange(item.label)}
                  >
                    <item.icon
                      className={cn(
                        'w-5 h-5',
                        item.active ? 'text-foreground' : 'text-muted-foreground'
                      )}
                    />
                    <span className={isCollapsed ? 'sr-only' : 'text-sm font-medium'}>{item.label}</span>
                    {item.label === 'Chat' && unreadChats > 0 && (
                      <span aria-label={`${unreadChats} unread messages`} className={cn('rounded-full bg-foreground px-1.5 text-[10px] font-semibold leading-5 text-background', !isCollapsed && 'ml-auto')}>
                        {unreadChats > 99 ? '99+' : unreadChats}
                      </span>
                    )}
                  </Button>
                </div>
              ))}
            </nav>

            {/* User Profile / Bottom */}
            <div className="p-4 mt-auto">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="My account"
                    className={cn(
                      'flex w-full items-center gap-3 p-2 rounded-xl text-left hover:bg-foreground/10 cursor-pointer transition-colors',
                      isCollapsed ? 'justify-center' : ''
                    )}
                  >
                    <Avatar className="w-9 h-9 border border-border">
                      <AvatarImage
                        src={currentUser?.photoURL || undefined}
                        referrerPolicy="no-referrer"
                      />
                      <AvatarFallback className="bg-muted text-muted-foreground">
                        {isPreview
                          ? 'JD'
                          : getUserInitials(pickUserForDisplay(userData, currentUser))}
                      </AvatarFallback>
                    </Avatar>
                    {!isCollapsed && (
                      <div className="flex-1 overflow-hidden">
                        <p className="text-sm font-medium text-sidebar-foreground truncate">
                          {isPreview
                            ? 'John Doe'
                            : getUserName(pickUserForDisplay(userData, currentUser))}
                        </p>
                      </div>
                    )}
                    {!isCollapsed && <MoreHorizontal className="w-4 h-4 text-muted-foreground ml-auto" />}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  sideOffset={10}
                  className="w-56 bg-card/50 backdrop-blur-xl border border-border text-foreground shadow-elevation4 rounded-2xl"
                >
                  <DropdownMenuLabel className="text-muted-foreground font-normal text-xs uppercase tracking-wider">
                    My Account
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator className="bg-border/50" />
                  <DropdownMenuItem
                    onClick={() => handleSectionChange('Settings')}
                    className="focus:bg-foreground/10 focus:text-foreground cursor-pointer py-2"
                  >
                    <Settings className="mr-2 h-4 w-4" />
                    <span>Settings</span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator className="bg-border/50" />
                  <DropdownMenuItem
                    onClick={async () => {
                      if (isPreview) {
                        return;
                      }
                      localStorage.removeItem('ZYNC-active-section');
                      await signOutAndClearState(auth);
                      navigate('/');
                    }}
                    className="text-destructive focus:text-destructive focus:bg-destructive/10 cursor-pointer py-2"
                  >
                    <LogOut className="mr-2 h-4 w-4" />
                    <span>Sign out</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </div>

        {/* Main Content Panel - The Floating Canvas */}
        <Main id={isPreview ? undefined : 'main-content'} tabIndex={-1} className="flex-1 min-w-0 h-full bg-transparent py-2 pr-2 relative z-20 overflow-hidden flex flex-col outline-none">
          <div className="h-full w-full p-0 bg-transparent flex flex-col min-h-0">
            <div className="h-full w-full bg-background border border-sidebar-border/40 shadow-elevation4 rounded-[32px] overflow-hidden relative flex flex-col">
              {/* Header - Always show for main app content */}
              <div className="flex items-center justify-between px-8 py-5 bg-transparent backdrop-blur-none sticky top-0 z-20">
                <div className="flex items-center gap-4">
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={toggleSidebar}
                    className="h-9 w-9 rounded-xl border border-border bg-card/40 hover:bg-card text-muted-foreground hover:text-foreground transition-all shrink-0"
                    title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
                    aria-expanded={!isCollapsed}
                  >
                    <PanelLeft className="w-5 h-5" />
                  </Button>
                  <Title className={cn('text-xl font-bold text-foreground tracking-tight', activeSection === 'Tasks' && 'sr-only')}>{activeSection}</Title>
                  <div className="flex items-center gap-2 font-bold">
                    {activeSection === 'Tasks' && (
                      <div className="inline-flex items-center gap-1 bg-card/50 border border-border rounded-xl p-1 backdrop-blur-md">
                        {(['My Tasks', 'Task Board', 'Assigned Tasks'] as const).map((label) => (
                          <button
                            key={label}
                            aria-pressed={tasksSubView === label}
                            onClick={() => setTasksSubView(label)}
                            className={cn(
                              'h-8 px-3 text-sm font-medium rounded-lg transition-colors',
                              tasksSubView === label
                                ? 'bg-secondary text-foreground shadow-sm'
                                : 'text-muted-foreground hover:text-foreground'
                            )}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    )}

                    {showCompactSpinner && (
                      <RefreshCw
                        className="w-4 h-4 animate-spin text-muted-foreground"
                        aria-label="Switching section"
                      />
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  {/* Header Actions */}
                  {activeToday !== undefined && (
                    <button
                      type="button"
                      onClick={() => handleSectionChange('Activity log')}
                      className="flex items-center gap-2 rounded-full border border-border bg-card/50 px-3 py-1.5 text-xs font-medium text-muted-foreground"
                    >
                      <Clock className="h-4 w-4" /> {formatDuration(activeToday)} today
                    </button>
                  )}
                  {!isPreview && <NotificationBell uid={currentUser?.uid} />}
                </div>
              </div>

              {userMeError && !userData && !isPreview && (
                <div className="px-4 pt-3 shrink-0 z-30">
                  <Alert className="border-destructive/40 bg-destructive/10 text-foreground">
                    <WifiOff className="h-4 w-4 text-destructive" />
                    <AlertTitle className="text-destructive">
                      Can&apos;t reach the server
                    </AlertTitle>
                    <AlertDescription className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between text-muted-foreground">
                      <span>
                        We couldn&apos;t load your account data. Try again in a moment or refresh
                        the page.
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="shrink-0 gap-2 border-destructive/30"
                        onClick={() => void refetchMe()}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Retry
                      </Button>
                    </AlertDescription>
                  </Alert>
                </div>
              )}

              {/* Content Area */}
              <div className="flex-1 overflow-y-auto relative z-10 w-full bg-transparent hover:overflow-y-overlay custom-scrollbar">
                <AnimatePresence mode="wait">
                  {userLoading && !isPreview ? (
                    <motion.div
                      key="skeleton"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.16 }}
                      className="p-8 h-full flex flex-col gap-6"
                    >
                      {/* Bento grid style liquid glass skeleton */}
                      <div className="flex gap-6 h-[30%]">
                        <motion.div
                          className="w-2/3 h-full rounded-3xl bg-surface-glass-thin backdrop-blur-md border border-border"
                          animate={{ opacity: [0.4, 0.8, 0.4] }}
                          transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
                        />
                        <motion.div
                          className="w-1/3 h-full rounded-3xl bg-surface-glass-thin backdrop-blur-md border border-border"
                          animate={{ opacity: [0.4, 0.8, 0.4] }}
                          transition={{
                            duration: 1.4,
                            repeat: Infinity,
                            ease: 'easeInOut',
                            delay: 0.2,
                          }}
                        />
                      </div>
                      <div className="flex gap-6 h-[70%]">
                        <motion.div
                          className="w-1/4 h-full rounded-3xl bg-surface-glass-thin backdrop-blur-md border border-border"
                          animate={{ opacity: [0.4, 0.8, 0.4] }}
                          transition={{
                            duration: 1.4,
                            repeat: Infinity,
                            ease: 'easeInOut',
                            delay: 0.1,
                          }}
                        />
                        <motion.div
                          className="w-3/4 h-full rounded-3xl bg-surface-glass-thin backdrop-blur-md border border-border"
                          animate={{ opacity: [0.4, 0.8, 0.4] }}
                          transition={{
                            duration: 1.4,
                            repeat: Infinity,
                            ease: 'easeInOut',
                            delay: 0.3,
                          }}
                        />
                      </div>
                    </motion.div>
                  ) : (
                    <motion.div
                      key="content"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: isExiting ? 0 : 1 }}
                      transition={{ duration: 0.16 }}
                      className="h-full w-full"
                    >
                      <ErrorBoundary where={activeSection} page={location.pathname + activeSection}>
                        <Suspense fallback={<ViewLoading />}>{renderActiveView()}</Suspense>
                      </ErrorBoundary>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </Main>
      </div>
      {!isPreview && <TaskLinkDialog currentUser={currentUser} users={usersList} />}
    </div>
  );
};

export default DesktopView;
