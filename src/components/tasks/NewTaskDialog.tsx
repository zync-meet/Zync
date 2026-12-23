import { FormEvent, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { createTask, TaskChanges } from '@/api/tasks';
import { QUEUED } from '@/lib/outbox';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import type { TaskStatus } from '@/lib/tasks';
import { TaskFields } from './TaskFields';

interface NewTaskDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projects: { id?: string; _id?: string; name: string; steps?: any[] }[];
  /** Values to start with. */
  projectId?: string;
  stepId?: string;
  status?: TaskStatus;
  assignedTo?: string | null;
  onCreated?: () => void;
}

const idOf = (item: { id?: string; _id?: string }) => item._id || item.id || '';
const AUTO_STEP = 'auto';

export const NewTaskDialog = ({
  open, onOpenChange, projects, projectId = '', stepId = '', status, assignedTo = null, onCreated,
}: NewTaskDialogProps) => {
  const [project, setProject] = useState('');
  const [step, setStep] = useState(AUTO_STEP);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [fields, setFields] = useState<TaskChanges>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) {return;}
    setProject(projectId || idOf(projects[0] || {}));
    setStep(stepId || AUTO_STEP);
    setTitle('');
    setDescription('');
    setFields({ assignedTo });
    // Only opening the dialog starts a new form; a live refresh behind it must not clear what was typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const steps = projects.find((item) => idOf(item) === project)?.steps || [];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim() || !project || saving) {return;}
    setSaving(true);
    try {
      const answer = await createTask(project, step === AUTO_STEP ? null : step, {
        title: title.trim(),
        ...(description.trim() ? { description } : {}),
        ...(status ? { status } : {}),
        ...fields,
      });
      toast.success(answer === QUEUED ? 'Saved on this device. It is sent when you are online.' : 'Task created');
      onOpenChange(false);
      onCreated?.();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>New task</DialogTitle>
          <DialogDescription>
            {projects.length === 0 ? 'Create a project first. Tasks live inside a project.' : 'Only the title is needed. You can add the rest later.'}
          </DialogDescription>
        </DialogHeader>
        {projects.length > 0 && (
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="new-task-title" className="text-xs text-muted-foreground">Title</Label>
              <Input
                id="new-task-title"
                autoFocus
                required
                maxLength={200}
                placeholder="What needs to be done?"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-task-description" className="text-xs text-muted-foreground">Description</Label>
              <Textarea
                id="new-task-description"
                maxLength={10000}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="new-task-project" className="text-xs text-muted-foreground">Project</Label>
                <Select
                  value={project}
                  onValueChange={(value) => {
                    setProject(value);
                    setStep(AUTO_STEP);
                    setFields((current) => ({ ...current, assignedTo: null }));
                  }}
                >
                  <SelectTrigger id="new-task-project" className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {projects.map((item) => (
                      <SelectItem key={idOf(item)} value={idOf(item)}>{item.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-task-step" className="text-xs text-muted-foreground">Step</Label>
                <Select value={step} onValueChange={setStep}>
                  <SelectTrigger id="new-task-step" className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={AUTO_STEP}>Automatic</SelectItem>
                    {steps.filter((item: any) => idOf(item)).map((item: any) => (
                      <SelectItem key={idOf(item)} value={idOf(item)}>{item.title}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <TaskFields
              projectId={project}
              value={fields}
              onChange={(changes) => setFields((current) => ({ ...current, ...changes }))}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
              <Button type="submit" disabled={saving || !title.trim()}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Create task
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};
