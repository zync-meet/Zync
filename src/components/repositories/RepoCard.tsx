import { GitFork, Star } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { OwnRepo } from '@/api/github';
import type { Project } from '@/api/projects';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatDistanceToNow } from 'date-fns';

/** The colours GitHub uses. */
const LANGUAGE_COLORS: Record<string, string> = {
  JavaScript: '#f1e05a',
  TypeScript: '#3178c6',
  Python: '#3572A5',
  Java: '#b07219',
  'C++': '#f34b7d',
  C: '#555555',
  'C#': '#178600',
  PHP: '#4F5D95',
  Ruby: '#701516',
  Go: '#00ADD8',
  Rust: '#dea584',
  Swift: '#F05138',
  Kotlin: '#A97BFF',
  Dart: '#00B4AB',
  HTML: '#e34c26',
  CSS: '#563d7c',
  Vue: '#41b883',
  Svelte: '#ff3e00',
  Shell: '#89e051',
  'Jupyter Notebook': '#DA5B0B',
};

/** One repository, with the way to its project in Zync when there is one. */
export const RepoCard = ({ repo, project, onEdit }: { repo: OwnRepo; project?: Project; onEdit: () => void }) => (
  <li className="flex flex-col gap-3 rounded-xl border bg-card/50 p-4">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <a href={repo.url} target="_blank" rel="noreferrer" className="block truncate font-medium hover:underline">{repo.name}</a>
        <p className="truncate text-xs text-muted-foreground">{repo.owner}</p>
      </div>
      <Badge variant="outline" className="capitalize">{repo.visibility}</Badge>
    </div>
    <p className="line-clamp-3 flex-1 break-words text-sm text-muted-foreground">{repo.description || 'No description'}</p>
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {repo.language && (
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: LANGUAGE_COLORS[repo.language] || '#8b949e' }} />
          {repo.language}
        </span>
      )}
      <span className="flex items-center gap-1" aria-label={`${repo.stars} stars`}><Star className="h-3.5 w-3.5" /> {repo.stars}</span>
      <span className="flex items-center gap-1" aria-label={`${repo.forks} forks`}><GitFork className="h-3.5 w-3.5" /> {repo.forks}</span>
      <span>Changed {formatDistanceToNow(new Date(repo.updatedAt), { addSuffix: true })}</span>
    </div>
    {(project || repo.canEdit) && (
      <div className="flex gap-2">
        {project && (
          <Button asChild size="sm">
            <Link to={`/dashboard/workspace/project/${project.id}`} state={{ from: '/dashboard/projects' }}>Open project</Link>
          </Button>
        )}
        {repo.canEdit && <Button size="sm" variant="outline" aria-label={`Edit ${repo.name}`} onClick={onEdit}>Edit</Button>}
      </div>
    )}
  </li>
);
