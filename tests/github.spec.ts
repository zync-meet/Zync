import { devices } from '@playwright/test';
import { expect, newPerson, openAs, test } from './helpers';

const REPOSITORIES = '/dashboard/projects';

test('connect GitHub, find a repository, change it, disconnect', async ({ browser }) => {
  const app = await openAs(browser, await newPerson('Ana Lee'), REPOSITORIES);
  const [popup] = await Promise.all([app.waitForEvent('popup'), app.getByRole('button', { name: 'Connect GitHub' }).click()]);
  await popup.getByRole('button', { name: /Add new account/ }).click();
  await popup.getByLabel('Email').fill(`octo.${Date.now()}@example.com`);
  await popup.getByRole('button', { name: /Sign in with/ }).click();
  await expect(app.getByText('Connected as octo-gardener', { exact: true })).toBeVisible();

  await app.getByLabel('Search repositories').fill('plants');
  await expect(app.getByRole('link', { name: 'garden-app' })).toBeVisible();
  await expect(app.getByRole('link', { name: 'old-notes' })).toHaveCount(0);
  await app.getByRole('button', { name: 'Edit garden-app' }).click();
  const dialog = app.getByRole('dialog');
  await dialog.getByLabel('Topics').fill('Big Plants');
  await dialog.getByRole('button', { name: 'Save on GitHub' }).click();
  await expect(app.getByText('Up to 20 topics')).toBeVisible();
  await dialog.getByLabel('Topics').fill('plants, water');
  await dialog.getByLabel('Description on GitHub').fill('Water and seeds');
  await dialog.getByRole('button', { name: 'Save on GitHub' }).click();
  await expect(app.getByText('Water and seeds')).toBeVisible();
  await expect(dialog).toHaveCount(0);

  await app.goto('/dashboard/settings');
  await app.getByRole('tab', { name: 'Integrations' }).click();
  await app.getByRole('button', { name: 'Disconnect' }).first().click();
  await app.getByRole('alertdialog').getByRole('checkbox').click();
  await app.getByRole('alertdialog').getByRole('button', { name: 'Confirm' }).click();
  await expect(app.getByText('GitHub is disconnected')).toBeVisible();
});

test('repositories on the phone, without internet, and when they could not be loaded', async ({ browser }) => {
  const ana = await newPerson('Ana Lee');
  await ana.api('POST', '/github/connect', { accessToken: `phone-${ana.uid}` });
  const app = await openAs(browser, ana, REPOSITORIES, devices['Pixel 7'], (page) =>
    page.context().route('**/api/github/repos', (route) => route.fulfill({ status: 502, json: { message: 'GitHub did not answer. Please try again.' } })));
  await expect(app.getByRole('alert')).toContainText('GitHub did not answer', { timeout: 20_000 });
  await app.context().unroute('**/api/github/repos');
  await app.getByRole('button', { name: 'Try again' }).click();
  await expect(app.getByRole('link', { name: 'old-notes' })).toBeVisible();
  await app.context().setOffline(true);
  await app.getByRole('button', { name: 'Home' }).click();
  await app.goBack();
  await expect(app.getByRole('link', { name: 'old-notes' })).toBeVisible();
});

test('a connection that GitHub ended is offered again', async ({ browser }) => {
  const ana = await newPerson('Ana Lee');
  await ana.api('POST', '/github/connect', { accessToken: `expired-${ana.uid}` });
  const app = await openAs(browser, ana, REPOSITORIES);
  await expect(app.getByRole('button', { name: 'Connect GitHub' })).toBeVisible();
});
