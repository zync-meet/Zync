import { FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { deleteProject, fetchRepoDetails, updateProject, updateRepoDetails, type Project, type Repo, type RepoDetails } from '@/api/projects';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useConfirm } from '@/hooks/use-confirm';
import { useRefreshProjects } from '@/hooks/useProjects';
import { RepoPicker } from './RepoPicker';

/** Runs one change and tells how it ended. */
const useSave = (projectId: string) => {
  const refresh = useRefreshProjects(projectId);
  const [saving, setSaving] = useState(false);
  const save = async (action: () => Promise<unknown>, done: string) => {
    setSaving(true);
    try {
      await action();
      await refresh();
      toast.success(done);
      return true;
    } catch (error) {
      toast.error((error as Error).message, { duration: 8000 });
      return false;
    } finally {
      setSaving(false);
    }
  };
  return { saving, save };
};

const About = ({ project }: { project: Project }) => {
  const { saving, save } = useSave(project.id);
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description || '');
  const changed = name.trim() !== project.name || description.trim() !== (project.description || '');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save(() => updateProject(project.id, { name, description }), 'Saved');
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="settings-name">Name</Label>
        <Input id="settings-name" required pattern=".*\S.*" maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="settings-description">Description</Label>
        <Textarea id="settings-description" rows={4} maxLength={8000} value={description} onChange={(event) => setDescription(event.target.value)} />
      </div>
      <Button type="submit" size="sm" disabled={saving || !changed || !name.trim()}>{saving ? 'Saving...' : 'Save'}</Button>
    </form>
  );
};

const RepoForm = ({ project, details }: { project: Project; details: RepoDetails }) => {
  const { saving, save } = useSave(project.id);
  const [form, setForm] = useState({ ...details, topics: details.topics.join(', ') });
  const set = (values: Partial<typeof form>) => setForm((current) => ({ ...current, ...values }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const topics = form.topics.split(',').map((topic) => topic.trim()).filter(Boolean);
    save(() => updateRepoDetails(project.id, { ...form, topics }), 'Saved on GitHub');
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="space-y-2">
        <Label htmlFor="repo-description">Description on GitHub</Label>
        <Input id="repo-description" maxLength={350} value={form.description} onChange={(event) => set({ description: event.target.value })} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="repo-homepage">Website</Label>
        <Input id="repo-homepage" type="url" placeholder="https://" value={form.homepage} onChange={(event) => set({ homepage: event.target.value })} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="repo-topics">Topics, with commas between them</Label>
        <Input id="repo-topics" value={form.topics} onChange={(event) => set({ topics: event.target.value })} />
      </div>
      <Button type="submit" size="sm" variant="outline" disabled={saving}>{saving ? 'Saving...' : 'Save on GitHub'}</Button>
    </form>
  );
};

/** The texts that GitHub shows on the page of the repository. */
const RepoTexts = ({ project }: { project: Project }) => {
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['project-repo', project.id, project.githubRepoName],
    queryFn: () => fetchRepoDetails(project.id),
    retry: false,
    // People also change these on GitHub, so nothing is remembered.
    gcTime: 0,
  });
  if (data) {return <RepoForm project={project} details={data} />;}
  if (!error) {return <p role="status" className="text-sm text-muted-foreground">Asking GitHub...</p>;}
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      <span role="alert">{error.message}</span>
      <Button size="sm" variant="ghost" disabled={isFetching} onClick={() => refetch()}>Try again</Button>
    </div>
  );
};

const Repository = ({ project }: { project: Project }) => {
  const { saving, save } = useSave(project.id);
  const { confirm } = useConfirm();
  const [choosing, setChoosing] = useState(false);

  const unlink = async () => {
    const sure = await confirm({
      title: 'Disconnect the repository?',
      description: 'The repository stays on GitHub. Tasks stay here, but they no longer follow its issues and commits.',
      checkboxLabel: 'Yes, disconnect it',
    });
    if (sure) {save(() => updateProject(project.id, { githubRepoName: null, githubRepoOwner: null }), 'The repository is disconnected');}
  };
  const link = async (repo: Repo) => {
    if (saving) {return;}
    const linked = await save(() => updateProject(project.id, { githubRepoName: repo.name, githubRepoOwner: repo.owner }), `${repo.full_name} is connected`);
    if (linked) {setChoosing(false);}
  };

  if (project.githubRepoName) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <a className="min-w-0 flex-1 truncate text-sm underline" href={`https://github.com/${project.githubRepoOwner}/${project.githubRepoName}`} target="_blank" rel="noreferrer">
            {project.githubRepoOwner}/{project.githubRepoName}
          </a>
          <Button size="sm" variant="outline" disabled={saving} onClick={unlink}>Disconnect</Button>
        </div>
        {project.githubDisconnectedAt && (
          <p className="text-sm text-amber-600 dark:text-amber-400">GitHub cannot find this repository. It was deleted, or Zync may no longer see it.</p>
        )}
        <RepoTexts project={project} />
      </div>
    );
  }
  return choosing ? (
    <RepoPicker chosen={[]} onToggle={link} />
  ) : (
    <Button size="sm" variant="outline" onClick={() => setChoosing(true)}>Connect a repository</Button>
  );
};

/** Everything the owner can change about a project. */
export const ProjectSettings = ({ project, open, onOpenChange }: { project: Project; open: boolean; onOpenChange: (open: boolean) => void }) => {
  const navigate = useNavigate();
  const refresh = useRefreshProjects();
  const { confirm } = useConfirm();
  const [deleting, setDeleting] = useState(false);

  const remove = async () => {
    const sure = await confirm({
      title: `Delete ${project.name}?`,
      description: `Its tasks, plan and chat are deleted for everyone and cannot come back.${project.githubRepoName ? ' The repository on GitHub stays.' : ''}`,
      checkboxLabel: 'Yes, delete this project',
    });
    if (!sure) {return;}
    setDeleting(true);
    try {
      await deleteProject(project.id);
      navigate('/dashboard/workspace', { replace: true });
      toast.success(`${project.name} is deleted`);
      await refresh();
    } catch (error) {
      toast.error((error as Error).message);
      setDeleting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Project settings</DialogTitle>
          <DialogDescription>Only you, the owner, can change these.</DialogDescription>
        </DialogHeader>
        <About project={project} />
        <section className="space-y-3 border-t border-border/20 pt-4">
          <h3 className="text-sm font-semibold">GitHub repository</h3>
          <Repository project={project} />
        </section>
        <section className="flex items-center justify-between gap-4 border-t border-border/20 pt-4">
          <p className="text-sm text-muted-foreground">Delete the project for everyone.</p>
          <Button size="sm" variant="destructive" disabled={deleting} onClick={remove}>{deleting ? 'Deleting...' : 'Delete project'}</Button>
        </section>
      </DialogContent>
    </Dialog>
  );
};
