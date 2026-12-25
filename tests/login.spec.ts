import { expect, linkFor, logIn, newEmail, newPerson, PASSWORD, test } from './helpers';

const signUp = async (page: any, name: string, email: string, password = PASSWORD) => {
  await page.goto('/signup');
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign Up' }).click();
};

test('a new person signs up, confirms the address and keeps the name', async ({ page }) => {
  const email = newEmail('Mia Wong');
  await signUp(page, 'Mia Wong', email);
  await expect(page).toHaveURL(/\/welcome$/);
  await page.getByRole('button', { name: 'Explore the dashboard' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText('Mia Wong').first()).toBeVisible();

  const bar = page.getByText('Please confirm your email');
  await expect(bar).toBeVisible();
  await page.request.get(await linkFor(email, 'VERIFY_EMAIL'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(bar).toBeHidden();

  await page.reload();
  await expect(page.getByText('Mia Wong').first()).toBeVisible();
  await expect(bar).toBeHidden();
});

test('sign-up explains what is wrong', async ({ page }) => {
  const { email } = await newPerson('Old Friend');
  await signUp(page, 'Somebody', email);
  await expect(page.getByRole('alert')).toContainText('already an account');

  await page.context().route(/pwnedpasswords/, (route) => route.fulfill({ body: 'D09CA3762AF61E59520943DC26494F8941B:99' })); // 123456
  await page.getByLabel('Password').fill('123456');
  await page.getByRole('button', { name: 'Sign Up' }).click();
  await expect(page).toHaveURL(/\/signup$/); // too short: the browser says so
});

test('a wrong password and an unknown address look the same', async ({ page }) => {
  const person = await newPerson('Ana Lee');
  for (const email of [person.email, newEmail('nobody')]) {
    await logIn(page, { email }, 'something-else');
    await expect(page.getByRole('alert')).toHaveText('The email address or the password is not right.');
  }
});

test('a forgotten password can be replaced', async ({ page }) => {
  const person = await newPerson('Ana Lee');
  await page.goto('/login');
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await page.getByLabel('Email').fill(newEmail('nobody'));
  await page.getByRole('button', { name: 'Send the link' }).click();
  await expect(page.getByText(/If nobody.* has an account/)).toBeVisible();

  await page.getByLabel('Email').fill(person.email);
  await page.getByRole('button', { name: 'Send the link' }).click();
  await expect(page.getByText(`If ${person.email} has an account`)).toBeVisible();
  await page.request.get(`${await linkFor(person.email, 'PASSWORD_RESET')}&newPassword=Another-horse-7`);

  await logIn(page, person);
  await expect(page.getByRole('alert')).toBeVisible();
  await logIn(page, person, 'Another-horse-7');
  await expect(page).toHaveURL(/\/(welcome|dashboard)$/);
});

test('a link to a page works after logging in, and logging out closes it', async ({ page }) => {
  const person = await newPerson('Ana Lee');
  await page.goto('/dashboard/notes?note=abc');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('Email').fill(person.email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/notes/);

  await page.goto('/login');
  await expect(page.getByText(person.email)).toBeVisible();
  await page.getByRole('button', { name: 'Use another account' }).click();
  await expect(page.getByLabel('Password')).toBeVisible();
  await page.goto('/dashboard/settings');
  await expect(page).toHaveURL(/\/login$/);
});

test('Google login makes an account with name and address', async ({ page }) => {
  await page.goto('/login');
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: 'Google' }).click()]);
  await popup.getByRole('button', { name: /Add new account/ }).click();
  await popup.getByLabel('Email').fill(newEmail('Gus Google'));
  await popup.getByLabel(/Display name/).fill('Gus Google');
  await popup.getByRole('button', { name: /Sign in with/ }).click();
  await expect(page).toHaveURL(/\/welcome$/);
  await page.getByRole('button', { name: 'Explore the dashboard' }).click();
  await expect(page.getByText('Gus Google').first()).toBeVisible();
  await expect(page.getByText('Please confirm your email')).toBeHidden();
});

test('closing the login window is not an error', async ({ page }) => {
  await page.goto('/login');
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: 'GitHub' }).click()]);
  await popup.close();
  await expect(page.getByRole('button', { name: 'GitHub' })).toBeEnabled({ timeout: 20_000 });
  await expect(page.getByRole('alert')).toBeHidden();
});

test('LinkedIn without its keys says so', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'LinkedIn' }).click();
  await expect(page.getByRole('alert')).toContainText('not set up yet');
  await expect(page).toHaveURL(/\/login$/);
});

test('somebody who has not confirmed the address cannot be found by it', async () => {
  const ana = await newPerson('Ana Lee');
  const fake = await newPerson('Not Ben', { confirmed: false });
  const { id } = await ana.api('POST', '/notes', { title: 'Plan', content: [] });
  expect(await ana.api('GET', `/users/search?query=${encodeURIComponent(fake.email)}`)).toEqual([]);
  await expect(ana.api('POST', `/notes/${id}/share`, { email: fake.email })).rejects.toThrow('404');
});
