import { useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, FolderX, Settings, Users } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { fetchReadme, type Project } from '@/api/projects';
import { ProjectPeople } from '@/components/project/ProjectPeople';
import { ProjectPlan } from '@/components/project/ProjectPlan';
import { ProjectSettings } from '@/components/project/ProjectSettings';
import { NewTaskDialog } from '@/components/tasks/NewTaskDialog';
import { ProjectTasks } from '@/components/tasks/ProjectTasks';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useTaskUpdates } from '@/hooks/use-task-updates';
import { useProject, useProjectNews, useRefreshProjects } from '@/hooks/useProjects';
import { ApiError, apiRequest } from '@/lib/api-request';
import { auth } from '@/lib/firebase';
import { ViewLoading } from '@/loading/ViewLoading';

const TITLES: Record<number, string> = { 403: 'You are not in this project', 404: 'This project does not exist' };
const HINTS: Record<number, string> = {
  403: 'Ask its owner to invite you. If you were in it before, the owner removed you.',
  404: 'It was deleted, or the link is wrong.',
};

const Readme = ({ project }: { project: Project }) => {
  const { data, error, isPending } = useQuery({
    queryKey: ['readme', project.githubRepoOwner, project.githubRepoName],
    queryFn: () => fetchReadme(project),
    retry: false,
  });
  if (isPending) {return <p role="status" className="text-sm text-muted-foreground">Loading...</p>;}
  if (error || !data) {return <p className="text-sm text-muted-foreground">{error?.message || 'This repository has no README.'}</p>;}
  return (
    <div className="prose max-w-none break-words dark:prose-invert">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{data}</ReactMarkdown>
    </div>
  );
};

const ProjectDetails = () => {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const back = () => navigate((location.state as { from?: string } | null)?.from || '/dashboard/workspace');
  const uid = auth.currentUser?.uid;
  const { data: project, error, isFetching, refetch } = useProject(id);
  const { data: users = [] } = useQuery({ queryKey: ['users', uid], queryFn: () => apiRequest<any[]>('/api/users') });
  const refresh = useRefreshProjects(id);
  const [newTask, setNewTask] = useState<{ stepId?: string } | null>(null);
  const [dialog, setDialog] = useState<'people' | 'settings' | null>(null);
  useProjectNews(id);
  useTaskUpdates({ userId: uid, projectIds: id ? [id] : [], onTaskChange: refresh });

  const refusal = error instanceof ApiError ? error.status : 0;
  if (!project || TITLES[refusal]) {
    if (!error) {return <ViewLoading />;}
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
        <FolderX className="h-8 w-8 text-muted-foreground" />
        <div role="alert" className="max-w-sm space-y-1">
          <h1 className="text-lg font-semibold">{TITLES[refusal] || 'The project could not be loaded'}</h1>
          <p className="text-sm text-muted-foreground">{HINTS[refusal] || error.message}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={back}><ArrowLeft className="mr-2 h-4 w-4" />Back</Button>
          {!TITLES[refusal] && <Button disabled={isFetching} onClick={() => refetch()}>{isFetching ? 'Loading...' : 'Try again'}</Button>}
        </div>
      </div>
    );
  }

  const isOwner = project.ownerUid === uid;
  const openDialog = (name: typeof dialog) => (open: boolean) => setDialog(open ? name : null);
  return (
    <div className="h-full flex-1 overflow-y-auto">
      <header className="flex items-start gap-3 border-b border-border/10 px-4 py-4 md:px-6">
        <Button variant="ghost" size="icon" className="shrink-0" aria-label="Back" onClick={back}><ArrowLeft className="h-5 w-5" /></Button>
        <div className="min-w-0 flex-1">
          <h1 className="break-words text-xl font-semibold md:text-2xl">{project.name}</h1>
          {project.description && <p className="line-clamp-2 text-sm text-muted-foreground">{project.description}</p>}
        </div>
        <Button variant="outline" size="sm" className="shrink-0 gap-2" onClick={() => setDialog('people')}>
          <Users className="h-4 w-4" /> <span className="sr-only sm:not-sr-only">People</span>
        </Button>
        {isOwner && (
          <Button variant="outline" size="sm" className="shrink-0 gap-2" onClick={() => setDialog('settings')}>
            <Settings className="h-4 w-4" /> <span className="sr-only sm:not-sr-only">Settings</span>
          </Button>
        )}
      </header>

      <Tabs defaultValue="tasks" className="p-4 md:p-6">
        <TabsList className="mb-4">
          <TabsTrigger value="tasks">Tasks</TabsTrigger>
          <TabsTrigger value="plan">Plan</TabsTrigger>
          {project.githubRepoName && <TabsTrigger value="readme">README</TabsTrigger>}
        </TabsList>
        <TabsContent value="tasks">
          <ProjectTasks project={project} users={users} onAddTask={(stepId) => setNewTask({ stepId })} onChanged={refresh} />
        </TabsContent>
        <TabsContent value="plan">
          <ProjectPlan project={project} onChanged={refresh} onDescribe={isOwner ? () => setDialog('settings') : undefined} />
        </TabsContent>
        {project.githubRepoName && <TabsContent value="readme"><Readme project={project} /></TabsContent>}
      </Tabs>

      <NewTaskDialog
        open={!!newTask}
        onOpenChange={(open) => !open && setNewTask(null)}
        projects={[project]}
        projectId={project.id}
        stepId={newTask?.stepId}
        onCreated={refresh}
      />
      <ProjectPeople project={project} open={dialog === 'people'} onOpenChange={openDialog('people')} onChanged={refresh} />
      {isOwner && <ProjectSettings project={project} open={dialog === 'settings'} onOpenChange={openDialog('settings')} />}
    </div>
  );
};

export default ProjectDetails;
