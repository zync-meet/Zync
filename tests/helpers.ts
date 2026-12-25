import { expect, type Browser, type Page, test as base } from '@playwright/test';

const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const EMULATOR = 'http://127.0.0.1:9099/emulator/v1/projects/demo-zync';
const API = 'http://127.0.0.1:5000/api';
export const PASSWORD = 'Correct-horse-9';

const post = async (url: string, body: unknown, headers = {}) => {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) { throw new Error(`${url}: ${JSON.stringify(data)}`); }
  return data;
};

let count = 0;
/** Every test has people of its own, so tests cannot disturb each other. */
export const newEmail = (name: string) => `${name.toLowerCase().replace(/\W+/g, '.')}.${process.pid}.${Date.now()}.${(count += 1)}@example.com`;

export interface Person {
  uid: string;
  name: string;
  email: string;
  api: (method: string, path: string, body?: unknown) => Promise<any>;
}

/** Somebody with a confirmed address and a profile on the server. */
export const newPerson = async (name: string, { confirmed = true } = {}): Promise<Person> => {
  const email = newEmail(name);
  const { localId: uid } = await post(`${AUTH}/accounts:signUp?key=demo`, { email, password: PASSWORD, displayName: name });
  await post(`${AUTH}/accounts:update?key=demo`, { localId: uid, displayName: name, emailVerified: confirmed }, { Authorization: 'Bearer owner' });
  const { idToken } = await post(`${AUTH}/accounts:signInWithPassword?key=demo`, { email, password: PASSWORD, returnSecureToken: true });
  const api: Person['api'] = async (method, path, body) => {
    const response = await fetch(API + path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) { throw new Error(`${method} ${path}: ${response.status} ${text}`); }
    return text ? JSON.parse(text) : null;
  };
  await api('POST', '/users/sync', { displayName: name, firstName: name.split(' ')[0], lastName: name.split(' ')[1] || '', timezone: 'Europe/Berlin' });
  return { uid, name, email, api };
};

/** The link in the last email that Firebase sent to this address. */
export const linkFor = async (email: string, kind: 'PASSWORD_RESET' | 'VERIFY_EMAIL'): Promise<string> => {
  const { oobCodes } = await (await fetch(`${EMULATOR}/oobCodes`)).json();
  const code = oobCodes.filter((item: any) => item.email === email && item.requestType === kind).pop();
  if (!code) { throw new Error(`No ${kind} email for ${email}`); }
  return code.oobLink;
};

/** Emails that the server sent to this address. */
export const mailsTo = async (email: string): Promise<{ subject: string; text: string }[]> =>
  (await (await fetch('http://127.0.0.1:5001/mails')).json()).filter((mail: any) => mail.to === email);

export const logIn = async (page: Page, person: { email: string }, password = PASSWORD) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(person.email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
};

/** Opens a page of the app as this person, in a browser of their own. `before` can change what the server answers. */
export const openAs = async (
  browser: Browser, person: Person, path = '/dashboard', options = {}, before?: (page: Page) => Promise<unknown>
): Promise<Page> => {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  await prepare(page);
  // The welcome page has a test of its own.
  await page.addInitScript((uid) => localStorage.setItem(`zync_welcome_done_${uid}`, '1'), person.uid);
  await before?.(page);
  await logIn(page, person);
  await page.waitForURL('**/dashboard');
  if (path !== '/dashboard') { await page.goto(path); }
  return page;
};

const problems = new WeakMap<Page, string[]>();
/** Nothing leaves this computer (Firebase loads its login window from Google), and errors in the page are collected. */
const prepare = async (page: Page) => {
  const found: string[] = [];
  problems.set(page, found);
  page.on('pageerror', (error) => found.push(error.message));
  page.on('response', (response) => {
    if (response.status() >= 500) { found.push(`${response.status()} ${response.request().method()} ${response.url()}`); }
  });
  await page.context().route(/^https?:\/\/(?!localhost|127\.0\.0\.1|apis\.google\.com)/, (route) =>
    route.request().url().includes('pwnedpasswords') ? route.fulfill({ body: '' }) : route.abort());
};
export const problemsOf = (page: Page) => problems.get(page) || [];

/** Fails a test when the page had an error, even if everything else looked right. */
export const test = base.extend({
  page: async ({ page }, runTest) => {
    await prepare(page);
    await runTest(page);
    expect(problemsOf(page), 'errors in the page').toEqual([]);
  },
});
export { expect };
