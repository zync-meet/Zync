import { describe, expect, it } from 'vitest';
import { byOrder, flattenTasks, isOverdue, normalizeStatus, orderOf, parseDay, planOrder, TaskItem, toDay } from './tasks';

const task = (id: string, order?: number) => ({ id, order, createdAt: '2026-01-01T00:00:00Z' }) as TaskItem;

/** Applies a plan and returns the ids in the order they would be shown. */
const place = (others: TaskItem[], index: number, moved: TaskItem) => {
  const orders = new Map(planOrder(others, index, moved).map((change) => [change.task.id, change.order]));
  return [...others, moved]
    .map((item) => ({ ...item, order: orders.get(item.id) ?? item.order }))
    .sort(byOrder)
    .map((item) => item.id);
};

describe('planOrder', () => {
  it('puts a task at the start, between two others and at the end, changing only that task', () => {
    const others = [task('a', 1), task('b', 2), task('c', 3)];
    const expected = [['x', 'a', 'b', 'c'], ['a', 'x', 'b', 'c'], ['a', 'b', 'x', 'c'], ['a', 'b', 'c', 'x']];
    expected.forEach((ids, index) => {
      expect(place(others, index, task('x', 99))).toEqual(ids);
      expect(planOrder(others, index, task('x', 99))).toHaveLength(1);
    });
  });

  it('works between tasks that share one position, such as tasks created together', () => {
    const others = [task('a'), task('b'), task('c'), task('d', orderOf(task('a')) + 5e6)];
    expect(place(others, 1, task('x', 5))).toEqual(['a', 'x', 'b', 'c', 'd']);
    expect(planOrder(others, 1, task('x', 5)).map((change) => change.task.id)).toEqual(['x', 'b', 'c']);
  });

  it('keeps working when tasks are dropped into the same gap many times', () => {
    let column = [task('a', 1.7e12), task('b', 1.7e12 + 1)];
    for (let i = 0; i < 100; i++) {
      const moved = task(`n${i}`, 0);
      const orders = new Map(planOrder(column, 1, moved).map((change) => [change.task.id, change.order]));
      column = [...column, moved].map((item) => ({ ...item, order: orders.get(item.id) ?? item.order })).sort(byOrder);
      expect(column[1].id).toBe(`n${i}`);
      expect(column.at(-1)?.id).toBe('b');
    }
  });
});

describe('due days', () => {
  it('reads a day as that day here, not in UTC', () => {
    expect(toDay(parseDay('2026-03-01')!)).toBe('2026-03-01');
    expect(parseDay('soon')).toBeNull();
  });

  it('is overdue only after the day has ended, and never once done', () => {
    const evening = new Date(2026, 2, 10, 23, 30);
    expect(isOverdue({ dueDate: '2026-03-10', status: 'Ready' }, evening)).toBe(false);
    expect(isOverdue({ dueDate: '2026-03-09', status: 'Ready' }, evening)).toBe(true);
    expect(isOverdue({ dueDate: '2026-03-09', status: 'Done' }, evening)).toBe(false);
    expect(isOverdue({ status: 'Ready' }, evening)).toBe(false);
  });
});

it('maps old status names onto the columns', () => {
  expect(['Pending', 'Completed', 'In Review', 'Active', undefined].map(normalizeStatus)).toEqual([
    'Ready', 'Done', 'PR Raised', 'Active', 'Ready',
  ]);
});

it('gives every task its project and step', () => {
  const [item] = flattenTasks([{ _id: 'p', name: 'P', ownerUid: 'u', steps: [{ _id: 's', title: 'S', tasks: [{ _id: 't', status: 'Pending' }] }] }]);
  expect(item).toMatchObject({ id: 't', status: 'Ready', projectId: 'p', projectName: 'P', projectOwnerId: 'u', stepId: 's', stepName: 'S' });
});
