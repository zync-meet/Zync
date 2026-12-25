import { expect, openAs, test } from './helpers';
import { join, twoPeople } from './people';

const ACTIVITY = '/dashboard/activity';

test('time and tasks: mine for me, and those of the team for its owner', async ({ browser }) => {
  const { ana, ben } = await twoPeople();
  const project = await ana.api('POST', '/projects', { name: 'Garden' });
  await join(ana, ben, project);
  const tasks = `/projects/${project.id}/steps/${project.steps[0].id || project.steps[0]._id}/tasks`;
  await ana.api('POST', tasks, { title: 'Water the roses', assignedTo: ben.uid, dueDate: '2020-01-01' });
  await ana.api('POST', tasks, { title: 'Dig a pond', assignedTo: ben.uid });

  const benApp = await openAs(browser, ben, ACTIVITY);
  const tile = (name: string) => benApp.locator('dl > div', { hasText: name });
  await expect(tile('Open tasks')).toContainText('2');
  await expect(tile('Open tasks')).toContainText('1 late');
  await expect(tile('Active today')).toContainText('1m');
  await expect(benApp.getByRole('button', { name: '1m today' })).toBeVisible();
  await expect(benApp.getByRole('region', { name: 'What happened' })).toContainText('New task: Dig a pond');
  await expect(benApp.getByRole('combobox', { name: 'Person' })).toHaveCount(0);

  const app = await openAs(browser, ana, ACTIVITY);
  await expect(app.getByRole('row', { name: /Ben Ray/ })).toContainText('1m');
  await app.getByRole('combobox', { name: 'Person' }).click();
  await app.getByRole('option', { name: 'Ben Ray' }).click();
  await expect(app.getByRole('region', { name: 'What happened' })).toContainText('Water the roses');
  await expect(app.getByRole('button', { name: 'Delete my activity' })).toHaveCount(0);

  await benApp.getByRole('button', { name: 'Delete my activity' }).click();
  await benApp.getByRole('alertdialog').getByRole('checkbox').click();
  await benApp.getByRole('alertdialog').getByRole('button', { name: 'Confirm' }).click();
  await expect(benApp.getByText('Nothing yet.')).toBeVisible();
});

test('activity that could not be loaded says so', async ({ browser }) => {
  const { ana } = await twoPeople();
  const app = await openAs(browser, ana, ACTIVITY, {}, (page) =>
    page.context().route('**/api/sessions?**', (route) => route.fulfill({ status: 503, json: { message: 'The server is busy' } })));
  await expect(app.getByRole('alert')).toContainText('The server is busy', { timeout: 20_000 });
  await app.context().unroute('**/api/sessions?**');
  await app.getByRole('button', { name: 'Try again' }).click();
  await expect(app.getByRole('row', { name: /Ben Ray/ })).toBeVisible();
});
