import { useEffect, useState } from 'react';
import { type Project, searchTasks, type TaskSearchResult } from '@/api/projects';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const MIN_LETTERS = 3;

const TaskSearch = ({ uid, onSelect }: { uid: string; onSelect: (task: TaskSearchResult) => void }) => {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ query: string; tasks: TaskSearchResult[]; error?: string } | null>(null);
  const words = query.trim();

  useEffect(() => {
    if (words.length < MIN_LETTERS) {return;}
    let current = true;
    const timer = setTimeout(() => {
      searchTasks(words, uid).then(
        (tasks) => current && setFound({ query: words, tasks }),
        (error: Error) => current && setFound({ query: words, tasks: [], error: error.message })
      );
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [words, uid]);

  const answer = found?.query === words ? found : null;
  const hint = words.length < MIN_LETTERS ? `Type at least ${MIN_LETTERS} letters.` : !answer ? 'Searching...' : answer.error || 'No task has these words in its title.';
  return (
    <Command shouldFilter={false} className="rounded-xl border border-border/10 bg-secondary/5">
      <CommandInput placeholder="Search tasks by title" value={query} onValueChange={setQuery} />
      <CommandList>
        <CommandEmpty>{hint}</CommandEmpty>
        <CommandGroup>
          {answer?.tasks.map((task) => (
            <CommandItem key={task.id} value={task.id} onSelect={() => onSelect(task)}>
              <div className="flex min-w-0 flex-col">
                <span className="truncate">{task.title}</span>
                <span className="text-xs text-muted-foreground">{task.projectName} · {task.status}</span>
              </div>
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </Command>
  );
};

interface TaskDialogsProps {
  user: { uid: string };
  projects: Project[];
  taskDialogOpen: boolean;
  setTaskDialogOpen: (open: boolean) => void;
  taskLinkDialogOpen: boolean;
  setTaskLinkDialogOpen: (open: boolean) => void;
  selectedTaskText: string;
  onCreateTask: (projectId: string) => void;
  onLinkTask: (task: TaskSearchResult) => void;
}

export const TaskDialogs = ({
  user, projects, taskDialogOpen, setTaskDialogOpen, taskLinkDialogOpen, setTaskLinkDialogOpen, selectedTaskText, onCreateTask, onLinkTask,
}: TaskDialogsProps) => (
  <>
    <Dialog open={taskDialogOpen} onOpenChange={setTaskDialogOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Make a task from this line</DialogTitle>
          <DialogDescription className="break-words">“{selectedTaskText}” Choose the project it belongs to.</DialogDescription>
        </DialogHeader>
        <Command className="rounded-xl border border-border/10 bg-secondary/5">
          <CommandInput placeholder="Search projects" />
          <CommandList>
            <CommandEmpty>{projects.length ? 'No project has this name.' : 'You have no projects yet.'}</CommandEmpty>
            <CommandGroup>
              {projects.map((project) => (
                <CommandItem key={project.id} value={`${project.name} ${project.id}`} onSelect={() => onCreateTask(project.id)}>{project.name}</CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
    <Dialog open={taskLinkDialogOpen} onOpenChange={setTaskLinkDialogOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Link a task</DialogTitle>
          <DialogDescription>A link to the task is added below the line you are on.</DialogDescription>
        </DialogHeader>
        <TaskSearch uid={user.uid} onSelect={onLinkTask} />
      </DialogContent>
    </Dialog>
  </>
);
