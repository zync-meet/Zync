import { expect, openAs, test } from './helpers';
import { join, twoPeople } from './people';

test('notifications: they arrive at once, lead to the task, and can be marked as read', async ({ browser }) => {
  const { ana, ben } = await twoPeople();
  const project = await ana.api('POST', '/projects', { name: 'Garden' });
  await join(ana, ben, project);
  await ben.api('POST', '/notifications/read', { all: true });
  const app = await openAs(browser, ben);
  const bell = app.getByRole('button', { name: 'Notifications', exact: true });
  await expect(bell).toBeVisible();
  const tasks = `/projects/${project.id}/steps/${project.steps[0].id || project.steps[0]._id}/tasks`;
  await ana.api('POST', tasks, { title: 'Water the roses', assignedTo: ben.uid });
  await app.getByRole('button', { name: 'Notifications, 1 unread' }).click();
  await app.getByRole('dialog').getByRole('button', { name: /Water the roses/ }).click();
  await expect(app).toHaveURL(/task=/);
  await expect(app.getByRole('dialog')).toContainText('Water the roses');
  await app.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await expect(bell).toBeVisible();

  await ana.api('POST', tasks, { title: 'Dig a pond', assignedTo: ben.uid });
  await app.getByRole('button', { name: 'Notifications, 1 unread' }).click();
  await app.getByRole('button', { name: 'Mark all as read' }).click();
  await expect(app.getByLabel('Unread')).toHaveCount(0);
});

test('notifications that could not be loaded say so', async ({ browser }) => {
  const { ana } = await twoPeople();
  const app = await openAs(browser, ana, '/dashboard', {}, (page) =>
    page.context().route('**/api/notifications', (route) => route.fulfill({ status: 503, json: { message: 'busy' } })));
  await app.getByRole('button', { name: 'Notifications', exact: true }).click();
  await expect(app.getByText('Could not load your notifications.')).toBeVisible();
  await app.context().unroute('**/api/notifications');
  await app.getByRole('button', { name: 'Try again' }).click();
  await expect(app.getByText('Could not load your notifications.')).toHaveCount(0);
});
