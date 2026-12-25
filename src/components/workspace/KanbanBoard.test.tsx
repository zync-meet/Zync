import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import KanbanBoard from './KanbanBoard';
import { flattenTasks } from '@/lib/tasks';

vi.mock('@/components/tasks/TaskDialog', () => ({ TaskDialog: ({ task }: any) => task && <p>Open: {task.title}</p> }));
vi.mock('@/lib/firebase', () => ({ auth: { currentUser: null } }));
afterEach(cleanup);

const show = (tasks: any[] = []) => {
  const onMoveTask = vi.fn();
  const onAddTask = vi.fn();
  const [step] = [{ _id: 's1', tasks: tasks.map((task, n) => ({ _id: `t${n}`, ...task })) }];
  render(<KanbanBoard tasks={flattenTasks([{ id: 'p1', name: 'Web', steps: [step] }])} users={[]} onMoveTask={onMoveTask} onAddTask={onAddTask} />);
  return { onMoveTask, onAddTask };
};
const column = (name: string) => within(screen.getByRole('region', { name }));

it('shows every column with its number of tasks, and old status names in the right one', () => {
  show([
    { title: 'New', status: 'Ready' },
    { title: 'Old', status: 'Pending' },
    { title: 'Finished', status: 'Completed' },
  ]);
  const counts = ['Ready', 'Active', 'In Progress', 'PR Raised', 'Done'].map((name) => column(name).getByRole('heading').nextSibling?.textContent);
  expect(counts).toEqual(['2', '0', '0', '0', '1']);
  expect(column('Ready').getByText('Old')).toBeTruthy();
  expect(column('Done').getByText('Finished')).toBeTruthy();
});

it('opens a task on a click without moving it', () => {
  const { onMoveTask } = show([{ title: 'Plan', status: 'Ready' }]);
  fireEvent.click(screen.getByText('Plan'));
  expect(screen.getByText('Open: Plan')).toBeTruthy();
  expect(onMoveTask).not.toHaveBeenCalled();
});

it('adds to a chosen column, except to PR Raised, which GitHub fills', () => {
  const { onAddTask } = show();
  fireEvent.click(column('Active').getByRole('button'));
  expect(onAddTask).toHaveBeenCalledWith('Active');
  expect(column('PR Raised').queryByRole('button')).toBeNull();
});
