import { useEffect, useId, useState } from 'react';
import { X } from 'lucide-react';
import { Assignee, fetchAssignees, TaskChanges } from '@/api/tasks';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { TASK_PRIORITIES, TaskPriority } from '@/lib/tasks';
import { getFullUrl } from '@/lib/utils';

const NONE = 'none';

interface TaskFieldsProps {
  projectId: string;
  value: Pick<TaskChanges, 'assignedTo' | 'priority' | 'dueDate' | 'labels'>;
  /** The saved name of the assignee, shown until the list of people has loaded. */
  assigneeName?: string | null;
  onChange: (changes: TaskChanges) => void;
  disabled?: boolean;
}

/** Assignee, priority, due date and labels. Used for a new task and for an existing one. */
export const TaskFields = ({ projectId, value, assigneeName, onChange, disabled }: TaskFieldsProps) => {
  const id = useId();
  const [people, setPeople] = useState<Assignee[]>([]);
  const [labelText, setLabelText] = useState('');
  const labels = value.labels || [];

  useEffect(() => {
    let cancelled = false;
    setPeople([]);
    if (projectId) {
      fetchAssignees(projectId)
        .then((list) => !cancelled && setPeople(list))
        .catch((error) => console.error('Failed to load people for this project', error));
    }
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const addLabel = () => {
    const label = labelText.trim();
    setLabelText('');
    if (label && !labels.includes(label)) {onChange({ labels: [...labels, label] });}
  };

  const isListed = people.some((person) => person.uid === value.assignedTo);

  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-assignee`} className="text-xs text-muted-foreground">Assignee</Label>
        <Select
          value={value.assignedTo || NONE}
          onValueChange={(uid) => onChange({ assignedTo: uid === NONE ? null : uid })}
          disabled={disabled}
        >
          <SelectTrigger id={`${id}-assignee`} className="h-9"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>Unassigned</SelectItem>
            {value.assignedTo && !isListed && (
              <SelectItem value={value.assignedTo}>{assigneeName || 'Unknown'}</SelectItem>
            )}
            {people.map((person) => (
              <SelectItem key={person.uid} value={person.uid}>
                <span className="flex items-center gap-2">
                  <Avatar className="h-5 w-5">
                    <AvatarImage src={getFullUrl(person.photoURL)} alt="" />
                    <AvatarFallback className="text-[9px]">{person.displayName.slice(0, 2).toUpperCase()}</AvatarFallback>
                  </Avatar>
                  {person.displayName}
                  {!person.inProject && <span className="text-xs text-muted-foreground">(joins project)</span>}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`${id}-priority`} className="text-xs text-muted-foreground">Priority</Label>
        <Select
          value={value.priority || NONE}
          onValueChange={(priority) => onChange({ priority: priority === NONE ? null : (priority as TaskPriority) })}
          disabled={disabled}
        >
          <SelectTrigger id={`${id}-priority`} className="h-9"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>No priority</SelectItem>
            {TASK_PRIORITIES.map((priority) => (
              <SelectItem key={priority} value={priority}>{priority}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`${id}-due`} className="text-xs text-muted-foreground">Due date</Label>
        <Input
          id={`${id}-due`}
          type="date"
          min="2000-01-01"
          max="2100-12-31"
          className="h-9 dark:[color-scheme:dark]"
          value={value.dueDate || ''}
          onChange={(event) => onChange({ dueDate: event.target.value || null })}
          disabled={disabled}
        />
      </div>

      <div className="space-y-1.5 sm:col-span-3">
        <Label htmlFor={`${id}-label`} className="text-xs text-muted-foreground">Labels</Label>
        <div className="flex flex-wrap items-center gap-1.5">
          {labels.map((label) => (
            <span key={label} className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-xs">
              {label}
              {!disabled && (
                <button
                  type="button"
                  aria-label={`Remove label ${label}`}
                  className="text-muted-foreground hover:text-foreground"
                  onClick={() => onChange({ labels: labels.filter((item) => item !== label) })}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </span>
          ))}
          {!disabled && labels.length < 10 && (
            <Input
              id={`${id}-label`}
              value={labelText}
              maxLength={30}
              placeholder="Add a label and press Enter"
              className="h-8 w-56 text-xs"
              onChange={(event) => setLabelText(event.target.value)}
              onBlur={addLabel}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ',') {
                  event.preventDefault();
                  addLabel();
                }
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
};
