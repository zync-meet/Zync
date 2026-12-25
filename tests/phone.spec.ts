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
