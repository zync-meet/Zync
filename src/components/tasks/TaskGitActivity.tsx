import { useEffect, useState } from 'react';
import { formatDistanceToNow } from 'date-fns';
import { ExternalLink, GitBranch, GitMerge, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { apiRequest } from '@/lib/api-request';
import type { TaskItem } from '@/lib/tasks';

interface GitActivity {
  commitCount: number;
  commits: { sha?: string; message: string; date?: string | null; url?: string }[];
  prUrl: string | null;
  merged: boolean;
}

/** Branch, commits and pull request of a task whose project is linked to a GitHub repository. */
export const TaskGitActivity = ({ task, isOwner }: { task: TaskItem; isOwner: boolean }) => {
  const [activity, setActivity] = useState<GitActivity | null>(null);
  const [failed, setFailed] = useState(false);
  const [merging, setMerging] = useState(false);
  const { id, projectId, stepId, status } = task;

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    apiRequest<GitActivity>(`/api/projects/${projectId}/steps/${stepId}/tasks/${id}/git-activity`)
      .then((data) => !cancelled && setActivity(data))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [id, projectId, stepId, status]);

  const merge = async () => {
    setMerging(true);
    try {
      await apiRequest(`/api/projects/tasks/${id}/merge-pr`, { method: 'POST' });
      toast.success('Pull request merged');
      setActivity((current) => current && { ...current, merged: true });
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setMerging(false);
    }
  };

  const prUrl = task.githubPrUrl || activity?.prUrl;

  return (
    <section className="space-y-2" aria-label="GitHub">
      <h3 className="text-sm font-semibold">GitHub</h3>
      <a
        href={`https://github.com/${task.githubRepoOwner}/${task.githubRepoName}`}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 text-sm hover:underline"
      >
        {task.githubRepoOwner}/{task.githubRepoName}
        <ExternalLink className="h-3 w-3" />
      </a>
      {task.githubBranchName && (
        <code className="flex items-center gap-2 overflow-hidden rounded-md bg-secondary/40 px-3 py-2 text-xs">
          <GitBranch className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{task.githubBranchName}</span>
        </code>
      )}
      {failed ? (
        <p className="text-xs text-muted-foreground">Could not load the commits.</p>
      ) : !activity ? (
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Loading commits" />
      ) : activity.commits.length === 0 ? (
        <p className="text-xs text-muted-foreground">No commits yet.</p>
      ) : (
        <ul className="space-y-1.5">
          {activity.commits.map((commit, index) => (
            <li key={commit.sha || index} className="flex gap-2 rounded-md bg-secondary/20 px-3 py-2 text-xs">
              {commit.sha && <code className="shrink-0 text-muted-foreground">{commit.sha}</code>}
              <span className="flex-1 truncate">{commit.message.split('\n')[0]}</span>
              {commit.date && (
                <span className="shrink-0 text-muted-foreground">
                  {formatDistanceToNow(new Date(commit.date), { addSuffix: true })}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {status === 'PR Raised' && prUrl && (
        <div className="flex gap-2 pt-1">
          <Button variant="outline" size="sm" className="gap-2" onClick={() => window.open(prUrl, '_blank', 'noopener')}>
            Open pull request <ExternalLink className="h-3.5 w-3.5" />
          </Button>
          {isOwner && (
            <Button size="sm" className="gap-2" disabled={merging || activity?.merged} onClick={merge}>
              <GitMerge className="h-3.5 w-3.5" />
              {activity?.merged ? 'Merged' : merging ? 'Merging…' : 'Merge'}
            </Button>
          )}
        </div>
      )}
    </section>
  );
};
