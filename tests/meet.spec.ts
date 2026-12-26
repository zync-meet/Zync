import { expect, openAs, problemsOf, test } from './helpers';
import { twoPeople } from './people';

const MEET = '/dashboard/meet';

test('a meeting is planned, seen by the other person, changed and cancelled', async ({ browser }) => {
  const { ana, ben } = await twoPeople();
  const app = await openAs(browser, ana, MEET);
  await expect(app.getByText('No meetings yet')).toBeVisible();
  await app.getByRole('button', { name: 'Schedule' }).click();
  const dialog = app.getByRole('dialog');
  await dialog.getByLabel('Title').fill('Plan the garden');
  await dialog.getByLabel('Date').fill('2099-05-04');
  await dialog.getByLabel('Time').fill('10:00');
  await dialog.getByRole('button', { name: 'Garden team' }).click();
  await expect(dialog.getByRole('checkbox', { name: 'Ben Ray' })).toBeChecked();
  await dialog.getByRole('button', { name: 'Schedule' }).click();
  await expect(app.getByRole('article')).toContainText('Plan the garden');

  const benApp = await openAs(browser, ben, MEET);
  await expect(benApp.getByRole('article')).toContainText('Plan the garden');
  await expect(benApp.getByRole('link', { name: 'Join' })).toHaveAttribute('href', /^https:\/\/meet\.google\.com\//);
  await expect(benApp.getByRole('button', { name: 'Edit Plan the garden' })).toHaveCount(0);

  await app.getByRole('button', { name: 'Edit Plan the garden' }).click();
  await dialog.getByLabel('Title').fill('Plan the pond');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(app.getByRole('article')).toContainText('Plan the pond');

  await app.getByRole('button', { name: 'Cancel Plan the pond' }).click();
  await app.getByRole('alertdialog').getByRole('checkbox').click();
  await app.getByRole('alertdialog').getByRole('button', { name: 'Confirm' }).click();
  await expect(app.getByRole('article')).toHaveCount(0);
  // Ben sees it at once, and also after opening the page again.
  await expect(benApp.getByText('No meetings yet')).toBeVisible();
  await benApp.reload();
  await expect(benApp.getByText('No meetings yet')).toBeVisible();
  expect(problemsOf(app)).toEqual([]);
});

test('a call starts at once in a new window, and says when it cannot', async ({ browser }) => {
  const { ana, ben } = await twoPeople();
  const app = await openAs(browser, ana, MEET);
  await app.context().route('https://meet.google.com/**', (route) => route.fulfill({ contentType: 'text/html', body: 'the call' }));
  await app.context().route('**/api/meet/invite', (route) => route.fulfill({ status: 500, json: { message: 'No link today' } }));
  await app.getByRole('button', { name: 'Start now' }).click();
  const dialog = app.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: 'Ben Ray' }).click();
  await dialog.getByRole('button', { name: 'Start with 1 person' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('No link today');
  expect(app.context().pages()).toHaveLength(1);

  await app.context().unroute('**/api/meet/invite');
  const opened = app.context().waitForEvent('page');
  await dialog.getByRole('button', { name: 'Start with 1 person' }).click();
  await (await opened).waitForURL(/meet\.google\.com/);
  await expect(app.getByRole('heading', { name: 'Happening now' })).toBeVisible();
  const { items } = await ben.api('GET', '/notifications');
  expect(items[0].title).toBe('Ana Lee invited you to a meeting');
});

test('meetings that could not be loaded do not look like an empty list', async ({ browser }) => {
  const { ana } = await twoPeople();
  await ana.api('POST', '/meet/schedule', { title: 'Plan the garden', startTime: '2099-05-04T10:00:00Z', participantIds: [] });
  const app = await openAs(browser, ana, MEET, {}, (page) =>
    page.context().route('**/api/meet/user/**', (route) => route.fulfill({ status: 503, json: { message: 'The server is busy' } })));
  await expect(app.getByRole('alert')).toContainText('The server is busy', { timeout: 20_000 });
  await app.context().unroute('**/api/meet/user/**');
  await app.getByRole('button', { name: 'Try again' }).click();
  await expect(app.getByRole('article')).toContainText('Plan the garden');
});
