import { FormEvent, useEffect, useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { suggestTasks, TaskSuggestion } from '@/api/project-ai';
import { createTask } from '@/api/tasks';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PriorityBadge } from './TaskBadges';

interface SuggestTasksDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: any;
  onCreated: () => void;
}

type Choice = TaskSuggestion & { picked: boolean };

/** The AI suggests tasks; only the ones the person leaves ticked are added. */
export const SuggestTasksDialog = ({ open, onOpenChange, project, onCreated }: SuggestTasksDialogProps) => {
  const [focus, setFocus] = useState('');
  const [choices, setChoices] = useState<Choice[]>([]);
  const [busy, setBusy] = useState<'asking' | 'adding' | null>(null);
  const [error, setError] = useState('');
  const projectId = project.id || project._id;
  const picked = choices.filter((choice) => choice.picked && choice.title.trim());

  useEffect(() => {
    if (!open) {return;}
    setFocus('');
    setChoices([]);
    setError('');
  }, [open]);

  const ask = async (event: FormEvent) => {
    event.preventDefault();
    setBusy('asking');
    setError('');
    try {
      const { suggestions } = await suggestTasks(projectId, focus.trim());
      setChoices(suggestions.map((suggestion) => ({ ...suggestion, picked: true })));
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const change = (index: number, changes: Partial<Choice>) =>
    setChoices((current) => current.map((choice, position) => (position === index ? { ...choice, ...changes } : choice)));

  const add = async () => {
    setBusy('adding');
    setError('');
    let left = picked;
    try {
      for (const choice of picked) {
        const { title, description, priority, stepId } = choice;
        await createTask(projectId, stepId, {
          title: title.trim(),
          ...(description ? { description } : {}),
          ...(priority ? { priority } : {}),
        });
        left = left.filter((item) => item !== choice);
      }
      onOpenChange(false);
    } catch (failure) {
      // Only what is not saved yet stays, so a second try adds nothing twice.
      setChoices(left);
      setError(`${left.length} of ${picked.length} tasks were not added. ${(failure as Error).message}`);
    }
    const added = picked.length - left.length;
    if (added > 0) {
      toast.success(`${added} task${added === 1 ? '' : 's'} added`);
      onCreated();
    }
    setBusy(null);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Suggest tasks with AI</DialogTitle>
          <DialogDescription>
            The AI looks at the description, architecture and existing tasks of {project.name}. Nothing is added until you say so.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={ask} className="space-y-1.5">
          <Label htmlFor="suggest-focus" className="text-xs text-muted-foreground">What should the tasks be about? (optional)</Label>
          <div className="flex gap-2">
            <Input
              id="suggest-focus"
              maxLength={500}
              placeholder="For example: login and sign up"
              value={focus}
              disabled={busy !== null}
              onChange={(event) => setFocus(event.target.value)}
            />
            <Button type="submit" variant={choices.length > 0 ? 'outline' : 'default'} className="shrink-0 gap-2" disabled={busy !== null}>
              {busy === 'asking' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {choices.length > 0 ? 'Suggest again' : 'Suggest'}
            </Button>
          </div>
        </form>

        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

        {choices.length > 0 && (
          <>
            <ul className="space-y-2" aria-label="Suggested tasks">
              {choices.map((choice, index) => (
                <li key={index} className="flex items-start gap-3 rounded-lg border border-border/40 p-3">
                  <Checkbox
                    className="mt-2"
                    checked={choice.picked}
                    disabled={busy !== null}
                    aria-label={`Add “${choice.title}”`}
                    onCheckedChange={(checked) => change(index, { picked: checked === true })}
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <Input
                      aria-label="Task title"
                      maxLength={200}
                      className="h-8 px-2 text-sm font-medium"
                      value={choice.title}
                      disabled={busy !== null}
                      onChange={(event) => change(index, { title: event.target.value })}
                    />
                    {choice.description && <p className="px-2 text-xs text-muted-foreground">{choice.description}</p>}
                    <div className="flex items-center gap-2 px-2 text-[11px] text-muted-foreground">
                      <span>{choice.stepName}</span>
                      <PriorityBadge priority={choice.priority} />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <DialogFooter>
              <Button variant="outline" disabled={busy !== null} onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button disabled={busy !== null || picked.length === 0} onClick={add}>
                {busy === 'adding' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Add {picked.length} task{picked.length === 1 ? '' : 's'}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};
