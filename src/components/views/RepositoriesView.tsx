import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { fetchOwnRepos, type OwnRepo, updateOwnRepo } from '@/api/github';
import type { RepoDetails } from '@/api/projects';
import { LoadFailed } from '@/components/LoadFailed';
import { RepoForm } from '@/components/project/RepoForm';
import { RepoCard } from '@/components/repositories/RepoCard';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Github } from '@/components/ui/GithubIcon';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useGitHubConnection } from '@/hooks/use-github-connection';
import { useMe } from '@/hooks/useMe';
import { useProjects } from '@/hooks/useProjects';
import { ApiError } from '@/lib/api-request';

const SHOWN_AT_ONCE = 60;

const FILTERS = {
  all: 'All repositories',
  linked: 'With a project in Zync',
  public: 'Public',
  private: 'Private',
  others: 'Owned by others',
};
type Filter = keyof typeof FILTERS;

const SORTS = { updated: 'Last changed', stars: 'Most stars', name: 'Name' };
type Sort = keyof typeof SORTS;

const compare: Record<Sort, (a: OwnRepo, b: OwnRepo) => number> = {
  updated: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
  stars: (a, b) => b.stars - a.stars,
  name: (a, b) => a.name.localeCompare(b.name),
};

const Choice = <T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: Record<T, string>;
  onChange: (value: T) => void;
}) => (
  <Select value={value} onValueChange={(next) => onChange(next as T)}>
    <SelectTrigger className="sm:w-52" aria-label={label}><SelectValue /></SelectTrigger>
    <SelectContent>
      {(Object.keys(options) as T[]).map((key) => <SelectItem key={key} value={key}>{options[key]}</SelectItem>)}
    </SelectContent>
  </Select>
);

const RepoList = ({ username }: { username?: string }) => {
  const queryClient = useQueryClient();
  const { data: projects = [] } = useProjects();
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['github', 'repositories'],
    queryFn: async () => {
      try {
        return await fetchOwnRepos();
      } catch (reason) {
        // GitHub no longer accepts the connection: the page then offers to connect again.
        if (reason instanceof ApiError && reason.status === 409) {queryClient.invalidateQueries({ queryKey: ['me'] });}
        throw reason;
      }
    },
  });
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('updated');
  const [limit, setLimit] = useState(SHOWN_AT_ONCE);
  const [editing, setEditing] = useState<OwnRepo | null>(null);
  const [saving, setSaving] = useState(false);

  if (!data) {
    return error
      ? <LoadFailed error={error} busy={isFetching} onRetry={refetch} />
      : <Loader2 className="mx-auto my-16 h-6 w-6 animate-spin text-muted-foreground" aria-label="Loading" />;
  }

  const projectOf = (repo: OwnRepo) =>
    projects.find(({ githubRepoName, githubRepoOwner }) => githubRepoName === repo.name && githubRepoOwner === repo.owner);
  const fits: Record<Filter, (repo: OwnRepo) => boolean> = {
    all: () => true,
    linked: (repo) => Boolean(projectOf(repo)),
    public: (repo) => repo.visibility === 'public',
    private: (repo) => repo.visibility === 'private',
    others: (repo) => repo.owner !== username,
  };
  const wanted = search.trim().toLowerCase();
  const found = data.repos
    .filter(fits[filter])
    .filter((repo) => [repo.name, repo.description, repo.language, ...repo.topics].some((text) => text?.toLowerCase().includes(wanted)))
    .sort(compare[sort]);

  const save = async (details: RepoDetails) => {
    if (!editing) {return;}
    setSaving(true);
    try {
      await updateOwnRepo(editing, details);
      await refetch();
      toast.success('Saved on GitHub');
      setEditing(null);
    } catch (reason) {
      toast.error((reason as Error).message, { duration: 8000 });
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Input type="search" aria-label="Search repositories" placeholder="Search repositories" value={search} onChange={(event) => setSearch(event.target.value)} />
        <Choice label="Show" value={filter} options={FILTERS} onChange={setFilter} />
        <Choice label="Sort by" value={sort} options={SORTS} onChange={setSort} />
      </div>
      {data.more && <p className="text-sm text-muted-foreground">You have very many repositories. The {data.repos.length} with the newest changes are here.</p>}
      {found.length === 0 && (
        <p className="py-16 text-center text-sm text-muted-foreground">
          {data.repos.length ? 'No repository fits.' : 'You have no repositories on GitHub yet.'}
        </p>
      )}
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {found.slice(0, limit).map((repo) => (
          <RepoCard key={repo.id} repo={repo} project={projectOf(repo)} onEdit={() => setEditing(repo)} />
        ))}
      </ul>
      {found.length > limit && (
        <Button variant="outline" className="self-center" onClick={() => setLimit(limit + SHOWN_AT_ONCE)}>Show more</Button>
      )}
      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing?.name}</DialogTitle>
            <DialogDescription>What GitHub shows about this repository.</DialogDescription>
          </DialogHeader>
          {editing && <RepoForm details={editing} saving={saving} onSave={save} />}
        </DialogContent>
      </Dialog>
    </>
  );
};

/** All repositories the person has on GitHub, on computers and phones. */
const RepositoriesView = () => {
  const { data: me } = useMe();
  const { connected, username, busy, connect } = useGitHubConnection();
  if (!me) {return null;}
  if (!connected) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
        <Github className="h-12 w-12" />
        <h2 className="text-xl font-semibold">See your repositories here</h2>
        <p className="max-w-md text-sm text-muted-foreground">Connect your GitHub account to find your repositories and open their projects.</p>
        <Button onClick={connect} disabled={busy}>{busy ? 'Connecting...' : 'Connect GitHub'}</Button>
      </div>
    );
  }
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 p-4 md:p-8">
      <p className="text-sm text-muted-foreground">Connected as {username}</p>
      <RepoList username={username} />
    </div>
  );
};

export default RepositoriesView;
