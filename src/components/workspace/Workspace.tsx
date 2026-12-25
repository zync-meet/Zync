import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { format } from 'date-fns';
import { FileText, FolderKanban, Plus, WifiOff } from 'lucide-react';
import type { Project } from '@/api/projects';
import { AddProjectDialog } from '@/components/project/AddProjectDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Github } from '@/components/ui/GithubIcon';
import { Progress } from '@/components/ui/progress';
import { usePinnedNotes } from '@/hooks/useNotes';
import { useProjectNews, useProjects, useRepoCheck } from '@/hooks/useProjects';
import { auth } from '@/lib/firebase';
import { flattenTasks } from '@/lib/tasks';
import { ViewLoading } from '@/loading/ViewLoading';

const ProjectCard = ({ project }: { project: Project }) => {
  const tasks = flattenTasks([project]);
  const done = tasks.filter((task) => task.status === 'Done').length;
  const isOwner = project.ownerUid === auth.currentUser?.uid;
  return (
    <Card className="relative flex flex-col border-border/10 transition-shadow focus-within:ring-2 focus-within:ring-ring hover:shadow-lg">
      <CardContent className="flex flex-1 flex-col gap-3 p-5">
        <div className="flex items-start gap-2">
          <h3 className="min-w-0 flex-1 text-lg font-semibold">
            {/* The link covers the whole card. */}
            <Link to={`/dashboard/workspace/project/${project.id}`} className="line-clamp-2 break-words outline-none after:absolute after:inset-0">
              {project.name}
            </Link>
          </h3>
          <Badge variant="secondary" className="shrink-0">{isOwner ? 'Yours' : 'Shared with you'}</Badge>
        </div>
        {project.description && <p className="line-clamp-2 text-sm text-muted-foreground">{project.description}</p>}
        <div className="mt-auto space-y-2 pt-2 text-xs text-muted-foreground">
          {tasks.length > 0 ? (
            <>
              <p>{done} of {tasks.length} tasks done</p>
              <Progress value={(done / tasks.length) * 100} aria-label="Tasks done" className="h-1.5" />
            </>
          ) : (
            <p>No tasks yet</p>
          )}
          {project.githubRepoName && (
            <p className="flex items-center gap-2">
              <Github className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{project.githubRepoOwner}/{project.githubRepoName}</span>
              {project.githubDisconnectedAt && <span className="shrink-0 text-amber-600 dark:text-amber-400">Not found on GitHub</span>}
            </p>
          )}
          <p>{isOwner ? 'Made' : `${project.owner?.displayName || 'Someone'} made it`} on {format(new Date(project.createdAt), 'MMM d, yyyy')}</p>
        </div>
      </CardContent>
    </Card>
  );
};

/** All projects of the person, on the computer and on the phone. */
const Workspace = () => {
  const [params, setParams] = useSearchParams();
  const { data: projects, error, isFetching, refetch } = useProjects();
  const { data: pinnedNotes = [] } = usePinnedNotes();
  const [adding, setAdding] = useState(false);
  useRepoCheck();
  useProjectNews();

  const asked = params.get('action') === 'create_project';
  useEffect(() => {
    if (!asked) {return;}
    setAdding(true);
    setParams((current) => {
      current.delete('action');
      return current;
    }, { replace: true });
  }, [asked, setParams]);

  if (!projects && !error) {return <ViewLoading />;}
  return (
    <div className="h-full flex-1 overflow-y-auto p-4 md:p-8">
      <div className="mx-auto w-full max-w-7xl space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold md:text-2xl">Projects</h2>
            <p className="text-sm text-muted-foreground">Yours, and those that others share with you.</p>
          </div>
          <Button className="shrink-0 gap-2" onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Add project</Button>
        </div>

        {pinnedNotes.length > 0 && (
          <section aria-label="Pinned notes" className="flex flex-wrap gap-2">
            {pinnedNotes.map((note) => (
              <Button key={note._id} asChild variant="outline" size="sm" className="max-w-full gap-2">
                <Link to={`/dashboard/notes?note=${note._id}`}><FileText className="h-4 w-4 shrink-0" /><span className="truncate">{note.title || 'Untitled'}</span></Link>
              </Button>
            ))}
          </section>
        )}

        {!projects ? (
          <div className="flex flex-col items-center gap-4 rounded-xl border border-dashed py-16 text-center">
            <WifiOff className="h-8 w-8 text-muted-foreground" />
            <p role="alert" className="text-sm text-muted-foreground">{error?.message}</p>
            <Button variant="outline" disabled={isFetching} onClick={() => refetch()}>{isFetching ? 'Loading...' : 'Try again'}</Button>
          </div>
        ) : projects.length === 0 ? (
          <div className="flex flex-col items-center gap-4 rounded-xl border border-dashed px-4 py-16 text-center">
            <FolderKanban className="h-8 w-8 text-muted-foreground" />
            <div>
              <h3 className="font-semibold">No projects yet</h3>
              <p className="mt-1 text-sm text-muted-foreground">A project holds the tasks, the plan and the people of one piece of work.</p>
            </div>
            <Button onClick={() => setAdding(true)}>Create your first project</Button>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {projects.map((project) => <ProjectCard key={project.id} project={project} />)}
          </div>
        )}
      </div>
      <AddProjectDialog open={adding} onOpenChange={setAdding} />
    </div>
  );
};

export default Workspace;
