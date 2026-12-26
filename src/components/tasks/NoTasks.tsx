import { Link } from 'react-router-dom';
import { Inbox } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Without a project there cannot be tasks, so that comes first. */
export const NoTasks = ({ hasProjects, title, hint, onAdd }: { hasProjects: boolean; title: string; hint: string; onAdd?: () => void }) => (
  <div className="flex flex-col items-center gap-4 px-4 py-16 text-center">
    <Inbox className="h-8 w-8 text-muted-foreground" />
    <div className="max-w-sm">
      <h3 className="font-semibold">{hasProjects ? title : 'No projects yet'}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{hasProjects ? hint : 'Tasks live inside a project. Create one first.'}</p>
    </div>
    {hasProjects ? (
      onAdd && <Button variant="outline" onClick={onAdd}>New task</Button>
    ) : (
      <Button asChild><Link to="/dashboard/workspace?action=create_project">Create a project</Link></Button>
    )}
  </div>
);
