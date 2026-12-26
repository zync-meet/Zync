import { expect, newPerson, openAs, problemsOf, test } from './helpers';
import { join, twoPeople } from './people';

const TASKS = '/dashboard/tasks';

test('without a project, tasks say where to begin', async ({ browser }) => {
  const app = await openAs(browser, await newPerson('Ana Lee'), TASKS);
  for (const tab of ['My Tasks', 'Task Board', 'Assigned Tasks']) {
    await app.getByRole('button', { name: tab }).click();
    await expect(app.getByRole('link', { name: 'Create a project' })).toBeVisible();
  }
});

test('one task: make it, change every part, finish it, delete it', async ({ browser }) => {
  const ana = await newPerson('Ana Lee');
  await ana.api('POST', '/projects', { name: 'Garden' });
  const app = await openAs(browser, ana, TASKS);
  await expect(app.getByText('You have no tasks')).toBeVisible();
  await app.getByRole('button', { name: 'New task' }).click();
  const dialog = app.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Create task' })).toBeDisabled();
  await dialog.getByLabel('Title').fill('Water the plants');
  await dialog.getByRole('button', { name: 'Create task' }).click();
  await app.getByRole('button', { name: 'Water the plants' }).click();

  await dialog.getByLabel('Status').click();
  await app.getByRole('option', { name: 'In Progress' }).click();
  await dialog.getByLabel('Due date').fill('2020-02-01');
  await dialog.getByPlaceholder('Add a subtask').fill('Fill the can');
  await dialog.getByPlaceholder('Add a subtask').press('Enter');
  await dialog.getByRole('checkbox', { name: 'Fill the can' }).check();
  await dialog.getByPlaceholder(/comment/i).fill('Twice a week');
  await dialog.getByRole('button', { name: /^(Send|Comment|Add comment)$/ }).click();
  await expect(dialog.getByText('Twice a week')).toBeVisible();
  await app.reload();
  await expect(app.getByText('TASK-1 · Planning · In Progress')).toBeVisible();
  await expect(app.getByText('1/1')).toBeVisible();

  await app.getByRole('button', { name: 'Water the plants' }).click();
  await dialog.getByLabel('Status').click();
  await app.getByRole('option', { name: 'Done' }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(app.getByText('0 open, 1 done.')).toBeVisible();
  await app.getByRole('button', { name: 'Water the plants' }).click();
  await dialog.getByRole('button', { name: 'Delete task' }).click();
  await app.getByRole('alertdialog').getByRole('button', { name: 'Delete task' }).click();
  await expect(app.getByText('You have no tasks')).toBeVisible();
  expect(problemsOf(app)).toEqual([]);
});

test('a task given to somebody appears for them at once', async ({ browser }) => {
  const { ana, ben } = await twoPeople();
  const project = await ana.api('POST', '/projects', { name: 'Garden' });
  await join(ana, ben, project);
  const [anaApp, benApp] = await Promise.all([openAs(browser, ana, TASKS), openAs(browser, ben, TASKS)]);
  await expect(benApp.getByText('You have no tasks')).toBeVisible();
  await anaApp.getByRole('button', { name: 'Assigned Tasks' }).click();
  await anaApp.getByRole('button', { name: 'New task' }).click();
  const dialog = anaApp.getByRole('dialog');
  await dialog.getByLabel('Title').fill('Dig a hole');
  await dialog.getByLabel('Assignee').click();
  await anaApp.getByRole('option', { name: 'Ben Ray' }).click();
  await dialog.getByRole('button', { name: 'Create task' }).click();
  await expect(anaApp.getByRole('region', { name: 'Garden' })).toContainText('Ben Ray');
  await expect(benApp.getByRole('button', { name: 'Dig a hole', exact: true })).toBeVisible();
  await benApp.getByRole('button', { name: /Notifications, \d unread/ }).click();
  await expect(benApp.getByText(/Dig a hole/).last()).toBeVisible();
  await benApp.keyboard.press('Escape');

  await benApp.getByRole('button', { name: 'Dig a hole', exact: true }).click();
  await expect(benApp.getByRole('dialog').getByRole('button', { name: 'Delete task' })).toHaveCount(0);
  await benApp.getByRole('dialog').getByLabel('Status').click();
  await benApp.getByRole('option', { name: 'Done' }).click();
  await expect(anaApp.getByText('0 open, 1 done.')).toBeVisible();
});

test('the board: drag a card with the mouse and with the keyboard', async ({ browser }) => {
  const ana = await newPerson('Ana Lee');
  const project = await ana.api('POST', '/projects', { name: 'Garden' });
  for (const title of ['Water', 'Dig']) {
    await ana.api('POST', `/projects/${project.id}/steps/${project.steps[0]._id || project.steps[0].id}/tasks`, { title });
  }
  const app = await openAs(browser, ana, TASKS);
  await app.getByRole('button', { name: 'Task Board' }).click();
  const column = (name: string) => app.getByRole('region', { name, exact: true });
  const from = (await column('Ready').getByText('Water').boundingBox())!;
  const to = (await column('Done').boundingBox())!;
  await app.mouse.move(from.x + 5, from.y + 5);
  await app.mouse.down();
  await app.mouse.move(to.x + 60, to.y + 120, { steps: 12 });
  await app.mouse.up();
  await expect(column('Done').getByText('Water')).toBeVisible();

  await column('Ready').getByRole('button', { name: /Dig/ }).focus();
  await app.keyboard.press('Space');
  // A key that comes before the board has measured its columns does nothing; no person is that fast.
  await expect(async () => {
    await app.keyboard.press('ArrowRight');
    await expect(column('Active').getByText('Dig')).toBeVisible({ timeout: 1000 });
  }).toPass();
  await app.keyboard.press('Space');
  await expect.poll(async () => (await ana.api('GET', '/projects'))[0].steps[0].tasks.map((task: any) => `${task.title} ${task.status}`).sort())
    .toEqual(['Dig Active', 'Water Done']);
  await app.reload();
  await expect(column('Active').getByText('Dig')).toBeVisible();
});

test('without internet: changes wait on this device and are sent later', async ({ browser }) => {
  const ana = await newPerson('Ana Lee');
  await ana.api('POST', '/projects', { name: 'Garden' });
  const app = await openAs(browser, ana, TASKS);
  await expect(app.getByText('You have no tasks')).toBeVisible();
  await app.context().setOffline(true);
  await app.getByRole('button', { name: 'New task' }).click();
  await app.getByRole('dialog').getByLabel('Title').fill('Buy seeds');
  await app.getByRole('dialog').getByRole('button', { name: 'Create task' }).click();
  await expect(app.getByText('Saved on this device. It is sent when you are online.')).toBeVisible();
  await expect(app.getByRole('button', { name: 'Buy seeds' })).toBeVisible();
  expect((await ana.api('GET', '/projects'))[0].steps[0].tasks || []).toHaveLength(0);
  await app.context().setOffline(false);
  await expect.poll(async () => (await ana.api('GET', '/projects'))[0].steps[0].tasks?.length, { timeout: 20_000 }).toBe(1);
});

test('a list that could not be loaded does not look empty', async ({ browser }) => {
  const app = await openAs(browser, await newPerson('Ana Lee'), TASKS, {}, (page) =>
    page.context().route('**/api/projects', (route) => route.fulfill({ status: 503, json: { message: 'The server is busy' } })));
  await expect(app.getByRole('alert')).toContainText('The server is busy', { timeout: 20_000 });
  await app.context().unroute('**/api/projects');
  await app.getByRole('button', { name: 'Try again' }).click();
  await expect(app.getByText('No projects yet')).toBeVisible();
});
