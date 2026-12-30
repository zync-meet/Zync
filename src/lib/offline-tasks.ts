import type { OutboxItem } from './db';

/** An id made here, in the form the database uses, so later changes can already name the new item. */
export const newId = () => {
  const time = Math.floor(Date.now() / 1000).toString(16).padStart(8, '0');
  const random = crypto.getRandomValues(new Uint8Array(8));
  return time + [...random].map((byte) => byte.toString(16).padStart(2, '0')).join('');
};

const idOf = (item: any) => item._id || item.id;

const applyOne = (project: any, { task: change, body, createdAt }: OutboxItem) => {
  if (!change) {return project;}
  const steps = project.steps || [];
  const mapTasks = (edit: (tasks: any[]) => any[]) => ({
    ...project,
    steps: steps.map((step: any) => ({ ...step, tasks: edit(step.tasks || []) })),
  });
  switch (change.action) {
    case 'create': {
      if (steps.some((step: any) => (step.tasks || []).some((task: any) => idOf(task) === change.id))) {return project;}
      const created = { status: 'Ready', ...body, _id: change.id, id: change.id, createdAt, order: body.order ?? +new Date(createdAt) };
      const home = steps.find((step: any) => idOf(step) === change.stepId) || steps[0];
      return home
        ? { ...project, steps: steps.map((step: any) => (step === home ? { ...step, tasks: [...(step.tasks || []), created] } : step)) }
        : { ...project, steps: [{ _id: 'waiting', id: 'waiting', title: 'General', tasks: [created] }] };
    }
    case 'update':
      return mapTasks((tasks) => tasks.map((task) => (idOf(task) === change.id ? { ...task, ...body } : task)));
    case 'delete':
      return mapTasks((tasks) => tasks.filter((task) => idOf(task) !== change.id));
    default:
      return project;
  }
};

/** Projects as they will be once everything that still waits on this device is sent. */
export const withWaitingChanges = <T>(projects: T[], waiting: OutboxItem[]): T[] =>
  projects.map((project: any) =>
    waiting
      .filter((item) => item.kind === 'task' && !item.error && item.scope === String(project.id || project._id))
      .reduce(applyOne, project)
  );
