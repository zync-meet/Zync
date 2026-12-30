import { describe, expect, it } from 'vitest';
import type { OutboxItem } from './db';
import { newId, withWaitingChanges } from './offline-tasks';

const change = (action: string, id: string, body: object = {}, more: object = {}) =>
  ({ kind: 'task', scope: 'p', body, createdAt: new Date().toISOString(), task: { action, id, ...more } }) as unknown as OutboxItem;
const project = () => ({ id: 'p', steps: [{ _id: 's1', tasks: [{ _id: 't1', title: 'One', status: 'Ready' }] }, { _id: 's2', tasks: [] }] });
const titles = (projects: any[]) => projects[0].steps.map((step: any) => step.tasks.map((task: any) => task.title));

describe('offline tasks', () => {
  it('makes ids the database accepts', () => {
    expect(newId()).toMatch(/^[a-f0-9]{24}$/);
    expect(newId()).not.toBe(newId());
  });

  it('shows a new task that is changed before it was sent', () => {
    const result = withWaitingChanges([project()], [change('create', 't2', { title: 'Two' }, { stepId: 's2' }), change('update', 't2', { title: 'Two!' })]);
    expect(titles(result)).toEqual([['One'], ['Two!']]);
  });

  it('changes and deletes tasks', () => {
    expect((withWaitingChanges([project()], [change('update', 't1', { status: 'Done' })]) as any)[0].steps[0].tasks[0]).toMatchObject({ title: 'One', status: 'Done' });
    expect(titles(withWaitingChanges([project()], [change('delete', 't1')]))).toEqual([[], []]);
  });

  it('puts a task somewhere when the project has no steps, and never twice', () => {
    expect(titles(withWaitingChanges([{ id: 'p', steps: [] }], [change('create', 't2', { title: 'Two' })]))).toEqual([['Two']]);
    expect(titles(withWaitingChanges([project()], [change('create', 't1', { title: 'One' })]))).toEqual([['One'], []]);
  });

  it('leaves out refused changes and other projects', () => {
    const refused = { ...change('delete', 't1'), error: 'No' };
    const elsewhere = { ...change('delete', 't1'), scope: 'q' };
    expect(titles(withWaitingChanges([project()], [refused, elsewhere]))).toEqual([['One'], []]);
  });
});
