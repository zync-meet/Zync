import { expect, newPerson, openAs, problemsOf, test } from './helpers';
import { twoPeople } from './people';

const PEOPLE = '/dashboard/people';

test('a first team, somebody joins, gets a role, and leaves: all without reloading', async ({ browser }) => {
  const [ana, ben] = await Promise.all([newPerson('Ana Lee'), newPerson('Ben Ray')]);
  const [anaApp, benApp] = await Promise.all([openAs(browser, ana, PEOPLE), openAs(browser, ben, PEOPLE)]);
  await expect(anaApp.getByRole('heading', { name: 'You are not in a team yet' })).toBeVisible();
  await anaApp.getByRole('button', { name: 'New team' }).click();
  await anaApp.getByRole('dialog').getByLabel('Name').fill('Garden team');
  await anaApp.getByRole('dialog').getByRole('button', { name: 'Create team' }).click();
  await expect(anaApp.getByRole('heading', { name: 'Garden team' })).toBeVisible();
  const code = (await anaApp.getByRole('region', { name: 'Team settings' }).locator('code').textContent())!;

  await benApp.getByRole('button', { name: 'Join a team' }).click();
  const dialog = benApp.getByRole('dialog');
  await dialog.getByLabel('Invite code').fill(code === '123456' ? '654321' : '123456');
  await dialog.getByRole('button', { name: 'Ask to join' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Team not found with this code');
  await dialog.getByLabel('Invite code').fill(code);
  await dialog.getByRole('button', { name: 'Ask to join' }).click();
  await expect(benApp.getByText(/Request sent/)).toBeVisible();

  const requests = anaApp.getByRole('region', { name: 'Requests to join' });
  await requests.getByRole('button', { name: 'Accept' }).click();
  await expect(anaApp.getByRole('region', { name: 'Members' })).toContainText('Ben Ray');
  await expect(benApp.getByRole('heading', { name: 'Garden team' })).toBeVisible();
  await expect(benApp.getByRole('button', { name: 'Invite by email' })).toHaveCount(0);

  await anaApp.getByRole('button', { name: 'Actions for Ben Ray' }).click();
  await anaApp.getByRole('menuitem', { name: 'Make admin' }).click();
  await expect(benApp.getByRole('button', { name: 'Invite by email' })).toBeVisible();
  await benApp.getByRole('button', { name: 'Rename' }).click();
  await benApp.getByRole('dialog').getByLabel('Name').fill('Flower team');
  await benApp.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(anaApp.getByRole('heading', { name: 'Flower team' })).toBeVisible();

  await benApp.getByRole('button', { name: 'Leave team' }).click();
  await benApp.getByRole('alertdialog').getByRole('checkbox').check();
  await benApp.getByRole('alertdialog').getByRole('button', { name: 'Confirm' }).click();
  await expect(benApp.getByRole('heading', { name: 'You are not in a team yet' })).toBeVisible();
  await expect(anaApp.getByRole('region', { name: 'Members' })).not.toContainText('Ben Ray');
  await expect(anaApp.getByRole('region', { name: 'Team activity' })).toContainText('Ben Ray left the team');
  expect(problemsOf(anaApp)).toEqual([]);
});

test('close friends, and a small chat beside the team', async ({ browser }) => {
  const { ana, ben } = await twoPeople();
  const app = await openAs(browser, ana, PEOPLE);
  const friends = app.getByRole('region', { name: 'Close friends' });
  await friends.getByRole('button', { name: 'Edit' }).click();
  const benBox = app.getByRole('dialog').getByRole('checkbox', { name: 'Ben Ray' });
  await benBox.click();
  await expect(benBox).toBeChecked();
  await expect(benBox).toBeEnabled();
  await expect(benBox).toBeChecked();
  await app.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await friends.getByRole('button', { name: 'Ben Ray' }).click();
  await app.getByRole('textbox', { name: /message/i }).fill('Hello Ben');
  await app.keyboard.press('Enter');
  await expect.poll(async () => JSON.stringify(await ben.api('GET', '/chat'))).toContain('Hello Ben');
});

test('teams that could not be loaded do not look like "no team"', async ({ browser }) => {
  const { ana } = await twoPeople();
  const app = await openAs(browser, ana, PEOPLE, {}, (page) =>
    page.context().route('**/api/teams/mine', (route) => route.fulfill({ status: 503, json: { message: 'The server is busy' } })));
  await expect(app.getByRole('alert')).toContainText('The server is busy', { timeout: 20_000 });
  await app.context().unroute('**/api/teams/mine');
  await app.getByRole('button', { name: 'Try again' }).click();
  await expect(app.getByRole('heading', { name: 'Garden team' })).toBeVisible();
  // Without internet, what was loaded before is still there.
  await app.context().setOffline(true);
  await app.getByRole('button', { name: 'Rename' }).click();
  await app.getByRole('dialog').getByLabel('Name').fill('Other');
  await app.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(app.getByRole('dialog').getByRole('alert')).toContainText('Could not reach the server');
});
