import { devices } from '@playwright/test';
import { expect, newPerson, openAs, test } from './helpers';

const DESIGN = '/dashboard/design';

test('designs: more of them, one site, a search, nothing found', async ({ browser }) => {
  const app = await openAs(browser, await newPerson('Ana Lee'), DESIGN);
  const designs = app.getByRole('listitem').filter({ hasText: /Dribbble|SiteInspire|Lapa Ninja|Awwwards/ });
  await expect(designs).toHaveCount(24);
  await app.getByRole('button', { name: 'Show more' }).click();
  await expect(designs).toHaveCount(48);
  await app.getByRole('button', { name: 'Awwwards' }).click();
  await expect(designs.filter({ hasText: 'Dribbble' })).toHaveCount(0);
  await app.getByLabel('Search designs').fill('qqqq');
  await app.keyboard.press('Enter');
  await expect(app.getByText('Nothing found for "qqqq"')).toBeVisible();
});

test('designs on the phone, and when they could not be loaded', async ({ browser }) => {
  const app = await openAs(browser, await newPerson('Ana Lee'), DESIGN, devices['Pixel 7'], (page) =>
    page.context().route('**/api/inspiration?**', (route) => route.fulfill({ status: 503, json: { message: 'The server is busy' } })));
  await expect(app.getByRole('alert')).toContainText('The server is busy', { timeout: 20_000 });
  await app.context().unroute('**/api/inspiration?**');
  await app.getByRole('button', { name: 'Try again' }).click();
  await expect(app.getByRole('listitem').filter({ hasText: 'Dribbble' }).first()).toBeVisible();
});
