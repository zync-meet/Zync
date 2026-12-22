import { FormEvent, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { addSubtask, deleteSubtask, updateSubtask } from '@/api/tasks';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import type { Subtask, TaskItem } from '@/lib/tasks';
import { cn } from '@/lib/utils';
import { EditableText } from './EditableText';

interface TaskSubtasksProps {
  task: TaskItem;
  onChange: (subtasks: Subtask[]) => void;
}

export const TaskSubtasks = ({ task, onChange }: TaskSubtasksProps) => {
  const [title, setTitle] = useState('');
  const subtasks = task.subtasks || [];

  const run = async (action: Promise<{ subtasks?: Subtask[] }>) => {
    try {
      onChange((await action).subtasks || []);
      return true;
    } catch (error) {
      toast.error((error as Error).message);
      onChange(subtasks);
      return false;
    }
  };

  const change = (subtask: Subtask, changes: Partial<Pick<Subtask, 'title' | 'done'>>) => {
    onChange(subtasks.map((item) => (item._id === subtask._id ? { ...item, ...changes } : item)));
    run(updateSubtask(task, subtask._id, changes));
  };

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (title.trim() && (await run(addSubtask(task, title)))) {setTitle('');}
  };

  return (
    <section className="space-y-2" aria-label="Subtasks">
      <h3 className="text-sm font-semibold">
        Subtasks
        {subtasks.length > 0 && (
          <span className="ml-2 text-xs font-normal text-muted-foreground">
            {subtasks.filter((subtask) => subtask.done).length} of {subtasks.length} done
          </span>
        )}
      </h3>
      <ul>
        {subtasks.map((subtask) => (
          <li key={subtask._id} className="flex items-start gap-1.5">
            <Checkbox
              className="mt-2"
              checked={subtask.done}
              aria-label={`${subtask.title} done`}
              onCheckedChange={(checked) => change(subtask, { done: checked === true })}
            />
            <EditableText
              singleLine
              label="Subtask"
              maxLength={200}
              value={subtask.title}
              className={cn('flex-1', subtask.done && 'text-muted-foreground line-through')}
              onSave={(text) => change(subtask, { title: text })}
            />
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0 text-muted-foreground"
              aria-label={`Delete subtask ${subtask.title}`}
              onClick={() => run(deleteSubtask(task, subtask._id))}
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </li>
        ))}
      </ul>
      {subtasks.length < 50 && (
        <form onSubmit={add} className="flex gap-2">
          <Input
            aria-label="New subtask"
            placeholder="Add a subtask"
            maxLength={200}
            className="h-8 text-sm"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          <Button type="submit" size="sm" variant="outline" className="h-8" disabled={!title.trim()} aria-label="Add subtask">
            <Plus className="h-4 w-4" />
          </Button>
        </form>
      )}
    </section>
  );
};
