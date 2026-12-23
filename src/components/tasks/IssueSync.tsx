import { useState } from 'react';
import { formatDistanceToNow } from 'date-fns';
import { Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { IssueSyncResult, setIssueSync, syncIssuesNow } from '@/api/github';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

const count = (number: number, one: string) => `${number} ${one}${number === 1 ? '' : 's'}`;

const summary = ({ added = 0, updated = 0 }: IssueSyncResult) =>
  added || updated
    ? [added && `${count(added, 'task')} added`, updated && `${count(updated, 'task')} updated`].filter(Boolean).join(', ')
    : 'Everything is up to date';

/** Turns the sync between tasks and GitHub Issues on or off, and shows how it is doing. */
export const IssueSync = ({ project, isOwner, onChanged }: { project: any; isOwner: boolean; onChanged: () => void }) => {
  const [busy, setBusy] = useState(false);
  const enabled = Boolean(project.githubIssueSync);
  const projectId = project.id || project._id;

  const run = async (action: () => Promise<IssueSyncResult>, message: (result: IssueSyncResult) => string) => {
    setBusy(true);
    try {
      const result = await action();
      toast.success(message(result));
      if (result.complete === false) {
        toast.info('This repository has more than 1,000 Issues. Zync took the oldest 1,000 first.');
      }
      onChanged();
    } catch (error) {
      toast.error((error as Error).message, { duration: 10000 });
    } finally {
      setBusy(false);
    }
  };

  const toggle = (on: boolean) =>
    run(() => setIssueSync(projectId, on), (result) => (on ? `Issues sync is on. ${summary(result)}.` : 'Issues sync is off. Your tasks and Issues stay.'));

  if (!enabled && !isOwner) {return null;}
  return (
    <section className="rounded-lg border border-border/20 bg-card/50 p-4" aria-label="GitHub Issues">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <Label htmlFor="issue-sync" className="text-sm font-semibold">Sync with GitHub Issues</Label>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {enabled
              ? `Changes go both ways with ${project.githubRepoOwner}/${project.githubRepoName}.`
              : 'Open Issues become tasks. After that, changes on one side also change the other side.'}
            {enabled && project.githubIssuesSyncedAt &&
              ` Last full check ${formatDistanceToNow(new Date(project.githubIssuesSyncedAt), { addSuffix: true })}.`}
          </p>
        </div>
        {enabled && (
          <Button variant="outline" size="sm" className="gap-2" disabled={busy} onClick={() => run(() => syncIssuesNow(projectId), summary)}>
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} /> Sync now
          </Button>
        )}
        {busy && !enabled && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Turning on" />}
        {isOwner && <Switch id="issue-sync" checked={enabled} disabled={busy} onCheckedChange={toggle} />}
      </div>
      {enabled && project.githubIssueLive === false && (
        <p className="mt-2 text-xs text-amber-600 dark:text-amber-500">
          GitHub does not send Issue news to Zync yet, so use “Sync now” to see changes made on GitHub. The person who runs this
          Zync server can fix it by turning on the “Issues” event of the GitHub App.
        </p>
      )}
    </section>
  );
};
