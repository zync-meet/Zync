import { describe, expect, it } from 'vitest';
import { entriesOn, toEntries } from './calendar-entries';

const task = (id: string, assignedTo: string | null, dueDate = '2026-03-10', status = 'Active') => ({
  id, number: 7, title: `Task ${id}`, dueDate, status, priority: null, assignedTo, assignedToName: null, projectId: 'p', projectName: 'Site',
});
const data = {
  tasks: [task('a', 'ana'), task('b', 'ben', '2026-03-10', 'Done')],
  meetings: [{ id: 'm', title: 'Sync', start: new Date(2026, 2, 10, 23, 30).toISOString(), end: new Date(2026, 2, 11, 0, 30).toISOString(), meetLink: 'https://meet', organizerId: 'ana' }],
  google: [{ id: 'g', title: 'Trip', allDay: true, start: '2026-03-10', end: '2026-03-12', link: null }],
  googleFailed: false,
};

describe('calendar entries', () => {
  it('puts a task on its own day in local time', () => {
    const [first] = toEntries({ ...data, google: [], meetings: [] });
    expect([first.start, first.end]).toEqual([new Date(2026, 2, 10), new Date(2026, 2, 11)]);
    expect(first.detail).toBe('TASK-7 · Site');
  });

  it('can show only the tasks of one person', () => {
    const titles = toEntries(data, { onlyUid: 'ben' }).map((entry) => entry.title);
    expect(titles).toEqual(['Task b', 'Trip', 'Sync']);
  });

  it('lists something on every day it covers, and not on the day after', () => {
    const entries = toEntries(data, { onlyUid: 'nobody' });
    const on = (day: number) => entriesOn(entries, new Date(2026, 2, day)).map((entry) => entry.title);
    expect(on(9)).toEqual([]);
    expect(on(10)).toEqual(['Trip', 'Sync']);
    expect(on(11)).toEqual(['Trip', 'Sync']);
    expect(on(12)).toEqual([]);
  });
});
