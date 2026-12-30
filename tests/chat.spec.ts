import type { Page } from '@playwright/test';
import { expect, newPerson, openAs, problemsOf, test } from './helpers';
import { twoPeople } from './people';

const CHAT = '/dashboard/chat';
const write = async (page: Page, text: string) => {
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill(text);
  await page.keyboard.press('Enter');
};
const messages = (page: Page) => page.getByRole('list', { name: 'Messages' });
const options = async (page: Page, text: string, action: string) => {
  const row = messages(page).getByRole('listitem').filter({ hasText: text }).first();
  await row.hover();
  await row.getByRole('button', { name: 'Message options' }).click();
  await page.getByRole('menuitem', { name: action }).click();
};

test('two people write, answer, react, change and delete, and see it at once', async ({ browser }) => {
  const { ana, ben } = await twoPeople();
  const [app, benApp] = await Promise.all([openAs(browser, ana, `${CHAT}?with=${ben.uid}`), openAs(browser, ben, CHAT)]);
  await expect(app.getByText('No messages yet. Say hello!')).toBeVisible();
  await write(app, 'Are the roses done?');
  await expect(benApp.getByLabel('1 unread', { exact: true })).toBeVisible();
  await benApp.getByRole('button', { name: /Ana Lee/ }).filter({ hasText: 'Are the roses done?' }).click();
  await expect(messages(benApp)).toContainText('Are the roses done?');
  await expect(benApp.getByLabel('1 unread', { exact: true })).toHaveCount(0);

  await options(benApp, 'Are the roses done?', 'Reply');
  await write(benApp, 'Almost');
  await expect(messages(app).getByRole('listitem').filter({ hasText: 'Almost' })).toContainText('Are the roses done?');
  await options(benApp, 'Almost', 'Edit');
  await write(benApp, 'Yes, all of them');
  await expect(messages(app)).toContainText('Yes, all of them');
  await options(app, 'Yes, all of them', 'React with 👍');
  await expect(messages(benApp).getByRole('button', { name: /👍 from Ana Lee/ })).toBeVisible();

  await options(app, 'Are the roses done?', 'Delete');
  await app.getByRole('alertdialog').getByRole('checkbox').click();
  await app.getByRole('alertdialog').getByRole('button', { name: 'Confirm' }).click();
  await expect(messages(benApp)).not.toContainText('Are the roses done?');
  expect(problemsOf(app)).toEqual([]);
  expect(problemsOf(benApp)).toEqual([]);
});

test('a group: start it, write, and leave it', async ({ browser }) => {
  const { ana, ben } = await twoPeople();
  const app = await openAs(browser, ana, CHAT);
  await app.getByRole('button', { name: 'New group' }).click();
  await app.getByRole('dialog').getByLabel('Name of the group').fill('Roses');
  await app.getByRole('dialog').getByText('Ben Ray').click();
  await app.getByRole('dialog').getByRole('button', { name: 'Create group' }).click();
  await write(app, 'Welcome');
  const benApp = await openAs(browser, ben, CHAT);
  await benApp.getByRole('button', { name: /Roses/ }).click();
  await expect(messages(benApp)).toContainText('Welcome');
  await benApp.getByRole('button', { name: 'Chat details' }).click();
  await benApp.getByRole('button', { name: 'Leave group' }).click();
  await benApp.getByRole('alertdialog').getByRole('checkbox').click();
  await benApp.getByRole('alertdialog').getByRole('button', { name: 'Confirm' }).click();
  await expect(benApp.getByRole('button', { name: /Roses/ })).toHaveCount(0);
});

test('without internet a message waits, and arrives later', async ({ browser }) => {
  const { ana, ben } = await twoPeople();
  const app = await openAs(browser, ana, `${CHAT}?with=${ben.uid}`);
  await write(app, 'First');
  await expect(messages(app)).toContainText('First');
  await expect.poll(async () => (await ben.api('GET', '/chat'))[0]?.lastMessage?.text).toBe('First');
  await app.context().setOffline(true);
  await write(app, 'Second');
  await expect(app.getByText('Will be sent when you are online')).toBeVisible();
  await app.context().setOffline(false);
  await expect.poll(async () => (await ben.api('GET', '/chat'))[0].lastMessage.text, { timeout: 25_000 }).toBe('Second');
  await expect(app.getByText('Will be sent when you are online')).toHaveCount(0);
});

test('chats that could not be loaded, and a chat of others', async ({ browser }) => {
  const { ana, ben } = await twoPeople();
  const cleo = await newPerson('Cleo Fox');
  const app = await openAs(browser, ana, CHAT, {}, (page) =>
    page.context().route('**/api/chat', (route) => route.fulfill({ status: 503, json: { message: 'The server is busy' } })));
  await expect(app.getByRole('alert')).toContainText('The server is busy', { timeout: 20_000 });
  await app.context().unroute('**/api/chat');
  await app.getByRole('button', { name: 'Try again' }).click();
  await expect(app.getByRole('alert')).toHaveCount(0);
  await app.goto(`${CHAT}?chat=${[ben.uid, cleo.uid].sort().join('_')}`);
  await expect(app.getByText('This chat is not available to you.')).toBeVisible();
});
