import { KeyboardEvent, useState } from 'react';
import {
  closestCenter, closestCorners, CollisionDetection, DndContext, DragEndEvent, DragOverEvent, DragOverlay, KeyboardSensor, PointerSensor, pointerWithin,
  useDroppable, useSensor, useSensors,
} from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { TaskBadges } from '@/components/tasks/TaskBadges';
import { TaskDialog } from '@/components/tasks/TaskDialog';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { TASK_COLUMNS, TaskItem, taskKey, TaskStatus, hasOpenPullRequest } from '@/lib/tasks';
import { cn, getFullUrl, getUserInitials } from '@/lib/utils';

interface KanbanBoardProps {
  /** Sorted by position. */
  tasks: TaskItem[];
  users: any[];
  /** Saves a move. `index` is the place among the other tasks of the column. */
  onMoveTask: (task: TaskItem, status: TaskStatus, index: number) => Promise<void>;
  onAddTask: (status: TaskStatus) => void;
  onChanged?: () => void;
}

type Columns = Record<TaskStatus, string[]>;

const isColumn = (id: unknown): id is TaskStatus => (TASK_COLUMNS as readonly unknown[]).includes(id);

const TaskCard = ({ task, users, className }: { task: TaskItem; users: any[]; className?: string }) => {
  const assignee = users.find((user) => user.uid === task.assignedTo);
  const name = assignee?.displayName || task.assignedToName || 'Unknown';
  return (
    <div className={cn('space-y-2 rounded-xl border border-border/20 bg-card p-3 shadow-sm transition-colors hover:border-border/60', className)}>
      <div className="flex items-start gap-2">
        <span className="min-w-0 flex-1 break-words text-sm font-medium leading-snug line-clamp-3">{task.title}</span>
        {task.assignedTo && (
          <Avatar className="h-6 w-6 shrink-0" title={name}>
            <AvatarImage src={getFullUrl(assignee?.photoURL)} alt={name} />
            <AvatarFallback className="bg-secondary text-[9px]">{getUserInitials({ displayName: name })}</AvatarFallback>
          </Avatar>
        )}
      </div>
      <TaskBadges task={task} />
      <p className="truncate text-[11px] text-muted-foreground">
        {[taskKey(task), task.projectName].filter(Boolean).join(' · ')}
      </p>
    </div>
  );
};

const SortableCard = ({ task, users, onOpen }: { task: TaskItem; users: any[]; onOpen: () => void }) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id });
  const startDrag = listeners?.onKeyDown as ((event: KeyboardEvent) => void) | undefined;
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn('cursor-pointer rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', isDragging && 'opacity-30')}
      {...attributes}
      {...listeners}
      aria-roledescription="task, press Enter to open or Space to move"
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !isDragging) {
          onOpen();
        } else {
          startDrag?.(event);
        }
      }}
    >
      <TaskCard task={task} users={users} />
    </div>
  );
};

const Column = ({ status, count, onAdd, children }: { status: TaskStatus; count: number; onAdd?: () => void; children: React.ReactNode }) => {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <section aria-label={status} className="flex h-full min-w-[190px] flex-col gap-3">
      <div className="flex h-11 shrink-0 items-center gap-2 rounded-xl border border-border/10 bg-secondary/10 px-3">
        <h3 className="truncate text-sm font-semibold">{status}</h3>
        <Badge variant="secondary" className="shrink-0">{count}</Badge>
        {onAdd && (
          <button
            type="button"
            aria-label={`Add a task to ${status}`}
            className="ml-auto rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
            onClick={onAdd}
          >
            <Plus className="h-4 w-4" />
          </button>
        )}
      </div>
      <div
        ref={setNodeRef}
        className={cn('custom-scrollbar flex-1 space-y-2.5 overflow-y-auto rounded-xl p-0.5 pb-10 transition-colors', isOver && 'bg-secondary/20')}
      >
        {children}
      </div>
    </section>
  );
};

const KanbanBoard = ({ tasks, users, onMoveTask, onAddTask, onChanged }: KanbanBoardProps) => {
  const [openTask, setOpenTask] = useState<TaskItem | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  // The arrangement while dragging. Outside a drag the board simply shows the tasks.
  const [preview, setPreview] = useState<Columns | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] },
    })
  );

  const byId = new Map(tasks.map((task) => [task.id, task]));
  const saved = Object.fromEntries(
    TASK_COLUMNS.map((status) => [status, tasks.filter((task) => task.status === status).map((task) => task.id)])
  ) as Columns;
  const columns = preview || saved;
  const dragged = draggedId ? byId.get(draggedId) : undefined;

  const columnOf = (id: unknown): TaskStatus | undefined =>
    isColumn(id) ? id : TASK_COLUMNS.find((status) => columns[status].includes(String(id)));

  const stopDrag = () => {
    setDraggedId(null);
    setPreview(null);
  };

  const handleDragOver = ({ active, over }: DragOverEvent) => {
    const from = columnOf(active.id);
    const to = columnOf(over?.id);
    if (!over || !from || !to || from === to) {return;}
    const id = String(active.id);
    const position = columns[to].indexOf(String(over.id));
    const target = [...columns[to]];
    target.splice(position < 0 ? target.length : position, 0, id);
    setPreview({ ...columns, [from]: columns[from].filter((item) => item !== id), [to]: target });
  };

  const handleDragEnd = async ({ active, over }: DragEndEvent) => {
    const id = String(active.id);
    const task = byId.get(id);
    const status = columnOf(active.id);
    stopDrag();
    if (!over || !task || !status) {return;}

    const list = columns[status];
    const overIndex = list.indexOf(String(over.id));
    const index = overIndex < 0 ? list.indexOf(id) : overIndex;
    const order = arrayMove(list, list.indexOf(id), index);
    if (status === task.status && order.join() === saved[status].join()) {return;}

    if (status === 'PR Raised' && task.status !== status && !hasOpenPullRequest(task)) {
      toast.info('A task moves to PR Raised by itself when its pull request is opened on GitHub.');
      return;
    }
    try {
      await onMoveTask(task, status, index);
    } catch (error) {
      toast.error(`The task was not moved. ${(error as Error).message}`);
    }
  };

  /** The column under the pointer decides, then the nearest card in it. The keyboard has no pointer. */
  const findTarget: CollisionDetection = (args) => {
    if (!args.pointerCoordinates) {return closestCorners(args);}
    const [column] = pointerWithin({ ...args, droppableContainers: args.droppableContainers.filter(({ id }) => isColumn(id)) });
    if (!column) {return [];}
    const cards = args.droppableContainers.filter(({ id }) => columns[column.id as TaskStatus].includes(String(id)));
    return cards.length > 0 ? closestCenter({ ...args, droppableContainers: cards }) : [column];
  };

  return (
    <div className="h-full w-full overflow-x-auto">
      <DndContext
        sensors={sensors}
        collisionDetection={findTarget}
        onDragStart={({ active }) => setDraggedId(String(active.id))}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={stopDrag}
      >
        <div className="grid h-full min-w-[1000px] grid-cols-5 gap-3 px-4 py-4">
          {TASK_COLUMNS.map((status) => (
            <Column
              key={status}
              status={status}
              count={columns[status].length}
              onAdd={status === 'PR Raised' ? undefined : () => onAddTask(status)}
            >
              <SortableContext items={columns[status]} strategy={verticalListSortingStrategy}>
                {columns[status].map((id) => {
                  const task = byId.get(id);
                  return task && <SortableCard key={id} task={task} users={users} onOpen={() => setOpenTask(task)} />;
                })}
              </SortableContext>
            </Column>
          ))}
        </div>
        <DragOverlay>{dragged && <TaskCard task={dragged} users={users} className="rotate-2 cursor-grabbing shadow-xl" />}</DragOverlay>
      </DndContext>

      <TaskDialog task={openTask} users={users} onClose={() => setOpenTask(null)} onChanged={onChanged} />
    </div>
  );
};

export default KanbanBoard;
