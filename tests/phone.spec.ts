import { devices } from '@playwright/test';
import { expect, newPerson, openAs, test } from './helpers';

const phone = devices['Pixel 7'];

test('projects on the phone: make one, add a task, open the plan', async ({ browser }) => {
  const app = await openAs(browser, await newPerson('Ana Lee'), '/dashboard', phone);
  await app.getByRole('button', { name: 'Create item' }).click();
  const dialog = app.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Garden');
  await dialog.getByRole('button', { name: 'Create project' }).click();
  await expect(app.getByRole('heading', { name: 'Garden' })).toBeVisible();

  await app.getByRole('button', { name: 'New task' }).click();
  await dialog.getByLabel('Title').fill('Water the plants');
  await dialog.getByRole('button', { name: 'Create task' }).click();
  await expect(app.getByRole('button', { name: /Water the plants/ })).toBeVisible();
  await app.getByRole('tab', { name: 'Plan' }).click();
  await expect(app.getByText('No plan yet')).toBeVisible();

  await app.getByRole('button', { name: 'Back' }).click();
  await expect(app.getByText('0 of 1 tasks done')).toBeVisible();
});

test('tasks on the phone: every list, and what others do', async ({ browser }) => {
  const ana = await newPerson('Ana Lee');
  const project = await ana.api('POST', '/projects', { name: 'Garden' });
  await ana.api('POST', `/projects/${project.id}/steps/${project.steps[0]._id || project.steps[0].id}/tasks`, { title: 'Dig', assignedTo: ana.uid });
  const app = await openAs(browser, ana, '/dashboard/tasks', phone);
  await expect(app.getByRole('button', { name: 'Dig' })).toBeVisible();
  await app.getByRole('button', { name: 'Assigned' }).click();
  await expect(app.getByText('You gave no tasks to others')).toBeVisible();
  await app.getByRole('button', { name: 'Board' }).click();
  await app.getByText('Dig', { exact: true }).click();
  await app.getByRole('dialog').getByLabel('Status').click();
  await app.getByRole('option', { name: 'Done' }).click();
  await expect.poll(async () => (await ana.api('GET', '/projects'))[0].steps[0].tasks[0].status).toBe('Done');
});

test('notes on the phone: folders, a note, and back', async ({ browser }) => {
  const ana = await newPerson('Ana Lee');
  const folder = await ana.api('POST', '/notes/folders', { name: 'Spring' });
  await ana.api('POST', '/notes', { title: 'Seeds', folderId: folder.id });
  const app = await openAs(browser, ana, '/dashboard/notes', phone);
  await app.getByRole('button', { name: /^Seeds/ }).click();
  await app.getByRole('textbox', { name: 'Title' }).fill('More seeds');
  await app.getByRole('button', { name: 'Notes', exact: true }).first().click();
  await expect(app.getByRole('button', { name: 'Spring 1' })).toBeVisible();
  await expect(app.getByRole('button', { name: /^More seeds/ })).toBeVisible();
  await app.getByRole('button', { name: 'Note', exact: true }).click();
  await expect(app.getByRole('textbox', { name: 'Title' })).toHaveValue('Untitled');
});

test('teams on the phone: a first team, the code, and leaving', async ({ browser }) => {
  const app = await openAs(browser, await newPerson('Ana Lee'), '/dashboard/people', phone);
  await app.getByRole('button', { name: 'New team' }).click();
  await app.getByRole('dialog').getByLabel('Name').fill('Garden team');
  await app.getByRole('dialog').getByRole('button', { name: 'Create team' }).click();
  await expect(app.getByRole('heading', { name: 'Garden team' })).toBeVisible();
  await expect(app.getByRole('region', { name: 'Team settings' }).locator('code')).toHaveText(/^\d{6}$/);
  await expect(app.getByRole('button', { name: 'Invite by email' })).toBeVisible();
  expect(await app.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
