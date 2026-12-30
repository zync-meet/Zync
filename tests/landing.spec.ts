import type { Page } from '@playwright/test';
import { expect, mailsTo, newEmail, test } from './helpers';

const apply = async (page: Page, email: string) => {
  await page.context().route('https://api.github.com/users/*', (route) =>
    route.request().url().endsWith('/octocat')
      ? route.fulfill({ json: { login: 'octocat', name: 'Octo Cat', avatar_url: '', bio: null } })
      : route.fulfill({ status: 404, json: { message: 'Not Found' } }));
  await page.goto('/');
  const name = page.getByPlaceholder('e.g. torvalds');
  await name.scrollIntoViewIfNeeded();
  await name.fill('nobody-here');
  await page.keyboard.press('Enter');
  await expect(page.getByText('GitHub user not found')).toBeVisible();
  await name.fill('octocat');
  await page.keyboard.press('Enter');
  await page.getByPlaceholder('Email address for invite').fill(email);
  await page.keyboard.press('Enter');
};

test('somebody asks to work on Zync, and the team gets the email', async ({ page }) => {
  const email = newEmail('Octo Cat');
  await apply(page, email);
  await expect(page.getByPlaceholder('Email address for invite')).toHaveCount(0);
  await expect.poll(async () => (await mailsTo('support@example.com')).some(({ text }) => text.includes(email))).toBe(true);
});

test('an application that could not be sent says so', async ({ page }) => {
  await page.context().route('**/api/collaborator', (route) => route.fulfill({ status: 429, json: { error: 'Too many. Try again later.' } }));
  await apply(page, newEmail('Octo Cat'));
  await expect(page.getByText('Too many. Try again later.')).toBeVisible();
});
