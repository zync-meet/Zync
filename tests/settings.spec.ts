import { expect, linkFor, logIn, mailsTo, newPerson, openAs, PASSWORD, test } from './helpers';

const PHOTO = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('a changed name stays after logging in again', async ({ page, browser }) => {
  const person = await newPerson('Ana Lee');
  const app = await openAs(browser, person, '/dashboard/settings');
  await expect(app.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await app.getByLabel('Display name').fill('Ana from Berlin');
  await app.getByLabel('Phone number').fill('030 1234');
  await app.getByRole('button', { name: 'Save changes' }).click();
  await expect(app.getByText('Your profile is saved')).toBeVisible();

  await logIn(page, person);
  await page.waitForURL(/welcome|dashboard/);
  await page.goto('/dashboard/settings');
  await expect(page.getByLabel('Display name')).toHaveValue('Ana from Berlin');
  await expect(page.getByLabel('Phone number')).toHaveValue('0301234');
});

test('what cannot be saved is said, and what was typed stays', async ({ browser }) => {
  const app = await openAs(browser, await newPerson('Ana Lee'), '/dashboard/settings');
  await app.getByLabel('Display name').fill('Ana Offline');
  await app.context().setOffline(true);
  await app.getByRole('button', { name: 'Save changes' }).click();
  await expect(app.getByText('Could not reach the server')).toBeVisible();
  await expect(app.getByLabel('Display name')).toHaveValue('Ana Offline');
  await app.context().setOffline(false);

  await app.getByLabel('Photo', { exact: true }).setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  await expect(app.getByText('Please choose a picture.')).toBeVisible();
});

test('a photo can be cut, and a failed upload is said', async ({ browser }) => {
  const app = await openAs(browser, await newPerson('Ana Lee'), '/dashboard/settings');
  await app.getByLabel('Photo', { exact: true }).setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PHOTO });
  const dialog = app.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: /apply|save|crop/i }).click();
  await expect(dialog).toBeHidden();
  // This server has no place for photos (Cloudinary), and says so.
  await expect(app.getByText('Photos are not set up on this server yet.')).toBeVisible();
});

test('the PIN: set, change, wrong, and forgotten', async ({ browser }) => {
  const person = await newPerson('Ana Lee');
  await person.api('POST', '/users/set-pin', { newPin: '1234' });
  const app = await openAs(browser, person, '/dashboard/settings?tab=security');
  const save = async (now: string, next: string, again = next) => {
    await app.getByLabel('Current PIN').fill(now);
    await app.getByLabel('New PIN', { exact: true }).fill(next);
    await app.getByLabel('New PIN again').fill(again);
    await app.getByRole('button', { name: 'Save PIN' }).click();
  };
  await save('1234', '5678', '5679');
  await expect(app.getByText('The two new PINs are not the same.')).toBeVisible();
  await save('9999', '5678');
  await expect(app.getByText('Invalid current PIN')).toBeVisible();
  await save('', '5678'); // logged in a moment ago
  await expect(app.getByText('Your PIN is saved')).toBeVisible();
  await person.api('POST', '/users/verify-pin', { pin: '5678' });
});

test('the password can be changed', async ({ page, browser }) => {
  const person = await newPerson('Ana Lee');
  const app = await openAs(browser, person, '/dashboard/settings?tab=security');
  await app.getByRole('button', { name: 'Change password' }).click();
  await expect(app.getByText(`The link is on its way to ${person.email}`)).toBeVisible();
  await page.request.get(`${await linkFor(person.email, 'PASSWORD_RESET')}&newPassword=Another-horse-7`);
  await logIn(page, person, 'Another-horse-7');
  await expect(page).toHaveURL(/\/(welcome|dashboard)$/);
});

test('a message to support arrives', async ({ browser }) => {
  const app = await openAs(browser, await newPerson('Ana Lee'), '/dashboard/settings?tab=support');
  const message = `Something is odd ${Date.now()}`;
  await app.getByLabel('Your message').fill(message);
  await app.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(app.getByText('Your message is sent')).toBeVisible();
  const mails = await mailsTo('support@example.com');
  expect(JSON.stringify(mails)).toContain(message);
});

test('an account can be deleted with the code from the email', async ({ page, browser }) => {
  const person = await newPerson('Ana Lee');
  await person.api('POST', '/projects', { name: 'Only mine' });
  const app = await openAs(browser, person, '/dashboard/settings?tab=security');
  await app.getByRole('button', { name: 'Delete my account' }).click();
  await expect(app.getByText('The project “Only mine” is deleted')).toBeVisible();
  await app.getByRole('button', { name: 'Email me a code to confirm' }).click();
  await expect(app.getByLabel(/Code from your email/)).toBeVisible();
  const [mail] = (await mailsTo(person.email)).slice(-1);
  const code = /\b\d{6}\b/.exec(mail.text)![0];
  await app.getByLabel(/Code from your email/).fill(code);
  await app.getByRole('button', { name: 'Delete my account for good' }).click();
  await app.waitForURL((url) => url.pathname === '/');

  await logIn(page, person, PASSWORD);
  await expect(page.getByRole('alert')).toHaveText('The email address or the password is not right.');
});
