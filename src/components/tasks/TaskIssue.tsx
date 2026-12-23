import { useState } from 'react';
import { AlertTriangle, CircleDot, ExternalLink, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { createIssue, retryIssue } from '@/api/github';
import { Button } from '@/components/ui/button';
import type { TaskItem } from '@/lib/tasks';

/** The GitHub Issue of a task: a link, a problem that needs attention, or a way to create one. */
export const TaskIssue = ({ task }: { task: TaskItem }) => {
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await action();
      toast.success(done);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!task.githubIssueNumber) {
    if (!task.issueSync) {return null;}
    return (
      <Button variant="outline" size="sm" className="gap-2" disabled={busy} onClick={() => run(() => createIssue(task), 'Issue created on GitHub')}>
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CircleDot className="h-3.5 w-3.5" />}
        Create GitHub Issue
      </Button>
    );
  }
  return (
    <div className="space-y-2">
      <a
        href={task.githubIssueUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 text-sm hover:underline"
      >
        <CircleDot className="h-3.5 w-3.5" aria-hidden />
        Issue #{task.githubIssueNumber}
        <ExternalLink className="h-3 w-3" aria-hidden />
      </a>
      {task.githubIssueError && (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden />
          <span className="flex-1">Your last change is not on GitHub yet. {task.githubIssueError}</span>
          <Button size="sm" variant="outline" className="h-7" disabled={busy} onClick={() => run(() => retryIssue(task), 'The Issue is up to date')}>
            Try again
          </Button>
        </div>
      )}
    </div>
  );
};
