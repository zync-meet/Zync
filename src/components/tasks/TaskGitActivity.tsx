import { useEffect, useState } from 'react';
import { formatDistanceToNow } from 'date-fns';
import { ExternalLink, GitBranch, GitMerge, GitPullRequest, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import { fetchGitActivity, GitActivity, mergePullRequest, TaskCommit, unlinkCommit } from '@/api/github';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { TaskItem } from '@/lib/tasks';
import { TaskIssue } from './TaskIssue';

const PR_STATE = { open: 'Open', closed: 'Closed', merged: 'Merged' } as const;

/** Issue, branch, pull request and commits of a task, for projects linked to a repository. */
export const TaskGitActivity = ({ task, isOwner }: { task: TaskItem; isOwner: boolean }) => {
  const [activity, setActivity] = useState<GitActivity | null>(null);
  const [failed, setFailed] = useState(false);
  const [merging, setMerging] = useState(false);
  const { id, projectId, stepId, status, githubPrState } = task;
  const linkedCommits = task.commits?.length || 0;

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    fetchGitActivity({ id, projectId, stepId })
      .then((data) => !cancelled && setActivity(data))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [id, projectId, stepId, status, githubPrState, linkedCommits]);

  const merge = async () => {
    setMerging(true);
    try {
      await mergePullRequest(id);
      toast.success('Pull request merged. The task is done.');
      setActivity((current) => current && { ...current, prState: 'merged' });
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setMerging(false);
    }
  };

  const unlink = async (commit: TaskCommit) => {
    try {
      await unlinkCommit(task, commit.id);
      setActivity((current) => current && { ...current, commits: current.commits.filter((item) => item.id !== commit.id) });
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  return (
    <section className="space-y-2" aria-label="GitHub">
      <h3 className="text-sm font-semibold">GitHub</h3>
      <a
        href={`https://github.com/${task.githubRepoOwner}/${task.githubRepoName}`}
        target="_blank"
        rel="noopener noreferrer"
        className="flex w-fit items-center gap-1 text-sm hover:underline"
      >
        {task.githubRepoOwner}/{task.githubRepoName}
        <ExternalLink className="h-3 w-3" />
      </a>
      <TaskIssue task={task} />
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
        <p className="text-xs text-muted-foreground">
          No commits yet.{task.number ? ` Write TASK-${task.number} in a commit message to link it here.` : ''}
        </p>
      ) : (
        <ul className="space-y-1.5">
          {activity.commits.map((commit) => (
            <li key={commit.id} className="flex items-center gap-2 rounded-md bg-secondary/20 px-3 py-2 text-xs">
              <code className="shrink-0 text-muted-foreground">{commit.sha}</code>
              {commit.url ? (
                <a href={commit.url} target="_blank" rel="noopener noreferrer" className="flex-1 truncate hover:underline">
                  {commit.message.split('\n')[0]}
                </a>
              ) : (
                <span className="flex-1 truncate">{commit.message.split('\n')[0]}</span>
              )}
              {commit.matchedBy === 'ai' && <Badge variant="outline" className="shrink-0 text-[10px]">Matched by AI</Badge>}
              {commit.date && (
                <span className="shrink-0 text-muted-foreground">
                  {formatDistanceToNow(new Date(commit.date), { addSuffix: true })}
                </span>
              )}
              {commit.matchedBy === 'ai' && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 shrink-0"
                  aria-label={`Remove commit ${commit.sha} from this task`}
                  onClick={() => unlink(commit)}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {activity?.prUrl && activity.prState && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button variant="outline" size="sm" className="gap-2" asChild>
            <a href={activity.prUrl} target="_blank" rel="noopener noreferrer">
              <GitPullRequest className="h-3.5 w-3.5" />
              Pull request #{activity.prNumber} · {PR_STATE[activity.prState]}
            </a>
          </Button>
          {isOwner && activity.prState === 'open' && (
            <Button size="sm" className="gap-2" disabled={merging} onClick={merge}>
              <GitMerge className="h-3.5 w-3.5" />
              {merging ? 'Merging…' : 'Merge'}
            </Button>
          )}
        </div>
      )}
    </section>
  );
};
