import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2, Lock } from 'lucide-react';
import { fetchRepos, type Repo } from '@/api/projects';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { useGitHubConnection } from '@/hooks/use-github-connection';
import { useProjects } from '@/hooks/useProjects';

const APP_PAGE = `https://github.com/apps/${import.meta.env.VITE_GITHUB_APP_NAME || 'ZYNC-meet'}/installations/new`;

/** A list of the person's repositories that are not in a project yet. */
export const RepoPicker = ({ chosen, onToggle }: { chosen: Repo[]; onToggle: (repo: Repo) => void }) => {
  const { connected, busy, connect } = useGitHubConnection();
  const { data: projects = [] } = useProjects();
  const { data: repos, isFetching, error, refetch } = useQuery({
    queryKey: ['github', 'app-repos'],
    queryFn: fetchRepos,
    enabled: connected,
    refetchOnMount: 'always',
    retry: false,
  });
  const [search, setSearch] = useState('');

  if (!connected) {
    return (
      <div className="space-y-3 rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
        <p>Connect GitHub to choose from your repositories.</p>
        <Button variant="outline" disabled={busy} onClick={connect}>{busy ? 'Please wait...' : 'Connect GitHub'}</Button>
      </div>
    );
  }
  if (!repos && isFetching) {
    return <p role="status" className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading your repositories...</p>;
  }

  const chooseOnGitHub = (
    <div className="flex flex-wrap items-center justify-center gap-2">
      <Button asChild variant="outline" size="sm"><a href={APP_PAGE} target="_blank" rel="noreferrer">Choose repositories on GitHub</a></Button>
      <Button variant="ghost" size="sm" disabled={isFetching} onClick={() => refetch()}>{isFetching ? 'Loading...' : 'Load again'}</Button>
    </div>
  );
  if (error || !repos) {
    return (
      <div className="space-y-3 rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
        <p role="alert">{error?.message}</p>
        {chooseOnGitHub}
      </div>
    );
  }

  const taken = new Set(projects.map(({ githubRepoOwner, githubRepoName }) => `${githubRepoOwner}/${githubRepoName}`.toLowerCase()));
  const free = repos.filter((repo) => !taken.has(repo.full_name.toLowerCase()));
  const shown = free.filter((repo) => repo.full_name.toLowerCase().includes(search.trim().toLowerCase()));
  const ids = new Set(chosen.map((repo) => repo.id));
  return (
    <div className="space-y-3">
      {free.length > 0 ? (
        <>
          <Input type="search" aria-label="Search repositories" placeholder="Search..." value={search} onChange={(event) => setSearch(event.target.value)} />
          <ul className="max-h-64 divide-y divide-border/20 overflow-y-auto rounded-lg border">
            {shown.map((repo) => (
              <li key={repo.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-secondary/40">
                  <Checkbox checked={ids.has(repo.id)} onCheckedChange={() => onToggle(repo)} />
                  <span className="min-w-0 flex-1 truncate text-sm">{repo.full_name}</span>
                  {repo.private && <Lock aria-label="Private" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                </label>
              </li>
            ))}
            {!shown.length && <li className="p-4 text-center text-sm text-muted-foreground">No repository has this name.</li>}
          </ul>
        </>
      ) : (
        <p className="py-4 text-center text-sm text-muted-foreground">
          {repos.length ? 'All repositories that Zync can see are already projects.' : 'Zync cannot see any of your repositories yet.'}
        </p>
      )}
      {chooseOnGitHub}
    </div>
  );
};
