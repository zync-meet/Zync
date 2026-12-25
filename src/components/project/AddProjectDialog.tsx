import { FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { createProject, planProject, type Repo } from '@/api/projects';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { useGitHubConnection } from '@/hooks/use-github-connection';
import { useRefreshProjects } from '@/hooks/useProjects';
import { RepoPicker } from './RepoPicker';

const Choice = ({ id, checked, onChange, disabled, title, hint }: {
  id: string; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean; title: string; hint: string;
}) => (
  <div className="flex items-start gap-3">
    <Checkbox id={id} className="mt-0.5" checked={checked} disabled={disabled} onCheckedChange={(on) => onChange(on === true)} aria-describedby={`${id}-hint`} />
    <div>
      <Label htmlFor={id} className="cursor-pointer">{title}</Label>
      <p id={`${id}-hint`} className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </div>
  </div>
);

const NewProject = ({ onDone }: { onDone: () => void }) => {
  const navigate = useNavigate();
  const refresh = useRefreshProjects();
  const { connected } = useGitHubConnection();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [withPlan, setWithPlan] = useState(false);
  const [withRepo, setWithRepo] = useState(false);
  const [isPrivate, setIsPrivate] = useState(true);
  const [step, setStep] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (step) {return;}
    const plan = withPlan && !!description.trim();
    setStep('Creating the project...');
    try {
      const project = await createProject({ name, description, ...(withRepo ? { newRepo: { isPrivate } } : {}) });
      if (plan) {
        setStep('The AI is writing the plan...');
        await planProject(project.id).then(
          ({ warning }) => warning && toast.warning(warning, { duration: 10000 }),
          (error) => toast.error(`The project is ready, but without a plan. ${error.message}`, { duration: 10000 })
        );
      }
      await refresh();
      onDone();
      navigate(`/dashboard/workspace/project/${project.id}`);
    } catch (error) {
      toast.error((error as Error).message, { duration: 8000 });
      setStep('');
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="project-name">Name</Label>
        <Input id="project-name" autoFocus required pattern=".*\S.*" maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="project-description">What is it about? (optional)</Label>
        <Textarea id="project-description" rows={4} maxLength={8000} value={description} onChange={(event) => setDescription(event.target.value)} />
      </div>
      <Choice
        id="with-plan"
        checked={withPlan && !!description.trim()}
        disabled={!description.trim()}
        onChange={setWithPlan}
        title="Write a first plan with AI"
        hint={description.trim() ? 'The AI reads your description and suggests how to build it.' : 'Describe the project first. You can also do this later.'}
      />
      {connected && (
        <Choice id="with-repo" checked={withRepo} onChange={setWithRepo} title="Also make a GitHub repository" hint="It gets the name of the project." />
      )}
      {connected && withRepo && (
        <div className="pl-7">
          <Choice id="private-repo" checked={isPrivate} onChange={setIsPrivate} title="Private repository" hint="Only people you allow can see the code." />
        </div>
      )}
      <DialogFooter className="items-center gap-2">
        <Button type="submit" disabled={!!step || !name.trim()} className="w-full sm:w-auto">
          {step ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{step}</> : 'Create project'}
        </Button>
      </DialogFooter>
    </form>
  );
};

const FromGitHub = ({ onDone }: { onDone: () => void }) => {
  const navigate = useNavigate();
  const refresh = useRefreshProjects();
  const [chosen, setChosen] = useState<Repo[]>([]);
  const [adding, setAdding] = useState(false);
  const toggle = (repo: Repo) =>
    setChosen((current) => (current.some(({ id }) => id === repo.id) ? current.filter(({ id }) => id !== repo.id) : [...current, repo]));

  const add = async () => {
    setAdding(true);
    const results = await Promise.allSettled(
      chosen.map((repo) => createProject({ name: repo.name, description: repo.description || '', githubRepoName: repo.name, githubRepoOwner: repo.owner }))
    );
    await refresh();
    setAdding(false);
    const failed = chosen.filter((_repo, index) => results[index].status === 'rejected');
    if (failed.length) {
      const [first] = results.filter((result) => result.status === 'rejected');
      toast.error(`Not added: ${failed.map(({ name }) => name).join(', ')}. ${first.reason.message}`, { duration: 10000 });
      setChosen(failed);
      return;
    }
    toast.success(chosen.length === 1 ? `${chosen[0].name} is now a project` : `${chosen.length} projects were added`);
    onDone();
    const [only] = results;
    if (results.length === 1 && only.status === 'fulfilled') {navigate(`/dashboard/workspace/project/${only.value.id}`);}
  };

  return (
    <div className="space-y-4">
      <RepoPicker chosen={chosen} onToggle={toggle} />
      <DialogFooter>
        <Button disabled={!chosen.length || adding} onClick={add} className="w-full sm:w-auto">
          {adding ? 'Adding...' : chosen.length > 1 ? `Add ${chosen.length} projects` : 'Add project'}
        </Button>
      </DialogFooter>
    </div>
  );
};

export const AddProjectDialog = ({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) => {
  const close = () => onOpenChange(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add a project</DialogTitle>
          <DialogDescription>Only the name is needed. You can change everything later.</DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="new">
          <TabsList className="mb-4 grid w-full grid-cols-2">
            <TabsTrigger value="new">New project</TabsTrigger>
            <TabsTrigger value="github">From GitHub</TabsTrigger>
          </TabsList>
          <TabsContent value="new"><NewProject onDone={close} /></TabsContent>
          <TabsContent value="github"><FromGitHub onDone={close} /></TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
};
