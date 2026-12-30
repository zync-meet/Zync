import { devices } from '@playwright/test';
import { expect, openAs, test } from './helpers';
import { join, twoPeople } from './people';

const CALENDAR = '/dashboard/calendar';
const day = () => new Intl.DateTimeFormat('en-CA').format(new Date());

const plan = async () => {
  const { ana, ben } = await twoPeople();
  const project = await ana.api('POST', '/projects', { name: 'Garden' });
  await join(ana, ben, project);
  const tasks = `/projects/${project.id}/steps/${project.steps[0].id || project.steps[0]._id}/tasks`;
  await ana.api('POST', tasks, { title: 'Water the roses', assignedTo: ana.uid, dueDate: day() });
  await ana.api('POST', tasks, { title: 'Dig a pond', assignedTo: ben.uid, dueDate: day() });
  const noon = new Date();
  noon.setHours(12, 0, 0, 0);
  await ana.api('POST', '/meet/schedule', { title: 'Plan the garden', startTime: noon.toISOString(), participantIds: [ben.uid] });
  return { ana, ben };
};

test('tasks and meetings of the day, and only mine', async ({ browser }) => {
  const { ana } = await plan();
  const app = await openAs(browser, ana, CALENDAR);
  await app.getByRole('button', { name: 'Day', exact: true }).click();
  const entry = (name: string) => app.getByRole('button', { name, exact: true });
  await expect(entry('Dig a pond')).toBeVisible();
  await app.getByRole('switch', { name: 'Only my tasks' }).click();
  await expect(entry('Dig a pond')).toHaveCount(0);
  await entry('Plan the garden').click();
  await expect(app.getByRole('dialog').getByRole('link', { name: 'Join' })).toBeVisible();
  await app.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  // The keyboard works too.
  await entry('Water the roses').focus();
  await app.keyboard.press('Enter');
  await expect(app).toHaveURL(/task=/);
  await expect(app.getByRole('dialog')).toContainText('Water the roses');
});

test('the calendar on the phone, and one that could not be loaded', async ({ browser }) => {
  const { ben } = await plan();
  const app = await openAs(browser, ben, CALENDAR, devices['Pixel 7'], (page) =>
    page.context().route('**/api/calendar/events?**', (route) => route.fulfill({ status: 503, json: { message: 'busy' } })));
  await expect(app.getByRole('alert')).toContainText('Could not load your calendar', { timeout: 20_000 });
  await app.context().unroute('**/api/calendar/events?**');
  await app.getByRole('button', { name: 'Try again' }).click();
  await expect(app.getByRole('button', { name: /Dig a pond/ })).toBeVisible();
  await expect(app.getByRole('button', { name: /Plan the garden/ })).toBeVisible();
  await app.getByRole('button', { name: 'Next week' }).click();
  await expect(app.getByText(/^Nothing on/)).toBeVisible();
});
