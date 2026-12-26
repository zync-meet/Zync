import AxeBuilder from '@axe-core/playwright';
import { devices, type Page } from '@playwright/test';
import { expect, newPerson, openAs, test, type Person } from './helpers';
import { join, twoPeople } from './people';

const RULES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** Contrast, names for screen readers, and one main part and heading on every page. */
const problemsIn = async (page: Page, where: string, part?: string) => {
  const axe = new AxeBuilder({ page }).options({ runOnly: { type: 'tag', values: RULES }, rules: { 'label-content-name-mismatch': { enabled: false }, ...(part ? {} : { 'landmark-one-main': { enabled: true }, 'page-has-heading-one': { enabled: true } }) } });
  // Moving pictures of the app on the landing page.
  axe.exclude('[data-picture]');
  if (part) { axe.include(part); }
  let { violations } = await axe.analyze();
  // Something that is still fading in is hard to read for a moment. A real problem is still there later.
  if (violations.length) {
    await page.waitForTimeout(2000);
    ({ violations } = await axe.analyze());
  }
  return violations.flatMap(({ id, nodes }) => nodes.map(({ target, any, html }) => `${where}: ${id} ${target.join(' ')} ${(any[0]?.message || '').replace(/^Element has insufficient color /, '')} ${html.slice(0, 160)}`));
};

/** Pictures from other websites, also on a computer without internet. */
const showPictures = (page: Page) => page.route(/^https:\/\/(?!127\.0\.0\.1)/, (route) =>
  route.request().resourceType() === 'image'
    ? route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><rect width="48" height="48" fill="#777"/></svg>' })
    : route.fallback());
const addPhoto = (person: Person) =>
  person.api('PUT', `/users/${person.uid}`, { photoURL: `https://res.cloudinary.com/zync/image/upload/${person.uid}.png` });

const PUBLIC = ['/', '/login', '/signup', '/privacy', '/privacy-policy', '/terms', '/nothing-here'];

for (const colorScheme of ['dark', 'light'] as const) {
  for (const [device, options] of [['computer', {}], ['phone', devices['Pixel 7']]] as const) {
    const look = { ...options, colorScheme, reducedMotion: 'reduce' as const };
    const prepare = async (page: Page) => {
      await showPictures(page);
      await page.addInitScript((theme) => localStorage.setItem('theme', theme), colorScheme);
    };

    test(`public pages can be used by everyone, ${colorScheme}, ${device}`, async ({ browser }) => {
      const page = await (await browser.newContext(look)).newPage();
      await prepare(page);
      const found: string[] = [];
      for (const path of PUBLIC) {
        await page.goto(path);
        await expect(page.getByRole('heading').first()).toBeVisible();
        found.push(...await problemsIn(page, path));
      }
      expect(found).toEqual([]);
    });

    test(`the app can be used by everyone, ${colorScheme}, ${device}`, async ({ browser }) => {
      test.setTimeout(90_000);
      const { ana, ben } = await twoPeople();
      if (colorScheme === 'dark') { await Promise.all([ana, ben].map(addPhoto)); }
      const project = await ana.api('POST', '/projects', { name: 'Garden' });
      await join(ana, ben, project);
      const tasks = `/projects/${project.id}/steps/${project.steps[0]._id || project.steps[0].id}/tasks`;
      const dueDate = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
      await ana.api('POST', tasks, { title: 'Dig', assignedTo: ana.uid, priority: 'High', labels: ['soil'], dueDate });
      await ana.api('POST', tasks, { title: 'Plant', assignedTo: ben.uid, priority: 'Low', status: 'In Progress' });
      const folder = await ana.api('POST', '/notes/folders', { name: 'Spring' });
      await ana.api('POST', '/notes', { title: 'Seeds', folderId: folder.id });
      await ana.api('POST', '/meet/schedule', { title: 'Plan the garden', startTime: new Date(Date.now() + 3_600_000).toISOString(), participantIds: [ben.uid] });
      const chat = [ana.uid, ben.uid].sort().join('_');
      await ben.api('POST', `/chat/${chat}/messages`, { clientId: crypto.randomUUID(), type: 'text', text: 'Hello Ana' });

      const page = await openAs(browser, ana, '/dashboard', look, prepare);
      const found: string[] = [];
      const pages = ['', '/workspace', `/workspace/project/${project.id}`, `/workspace/project/${project.id}/architecture`, '/calendar', '/design', '/tasks', '/notes', '/activity', '/people', '/meet', '/settings', '/chat', `/chat?chat=${chat}`];
      for (const path of pages) {
        await page.goto(`/dashboard${path}`);
        await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => undefined);
        found.push(...await problemsIn(page, path || '/dashboard'));
      }
      expect(found).toEqual([]);
    });
  }

  test(`windows and menus can be used by everyone, ${colorScheme}`, async ({ browser }) => {
    const { ana, ben } = await twoPeople();
    const project = await ana.api('POST', '/projects', { name: 'Garden' });
    await join(ana, ben, project);
    await ana.api('POST', `/projects/${project.id}/steps/${project.steps[0]._id || project.steps[0].id}/tasks`, { title: 'Dig', assignedTo: ana.uid });
    const page = await openAs(browser, ana, '/dashboard', { colorScheme, reducedMotion: 'reduce' }, (opened) =>
      opened.addInitScript((theme) => localStorage.setItem('theme', theme), colorScheme));
    const found: string[] = [];
    const windows: [string, string, 'dialog' | 'menu'][] = [
      ['/workspace', 'New Project', 'dialog'],
      ['/tasks', 'Dig', 'dialog'],
      [`/workspace/project/${project.id}`, 'New task', 'dialog'],
      [`/workspace/project/${project.id}`, 'Settings', 'dialog'],
      ['/meet', 'Schedule', 'dialog'],
      ['/people', 'New team', 'dialog'],
      ['/chat', 'New group', 'dialog'],
      ['', 'Notifications', 'dialog'],
      ['', 'My account', 'menu'],
    ];
    for (const [path, name, role] of windows) {
      await page.goto(`/dashboard${path}`);
      await page.getByRole('main').or(page.locator('body')).getByRole('button', { name, exact: name === 'Settings' }).last().click();
      await expect(page.getByRole(role).first(), `${path}: ${name}`).toBeVisible();
      found.push(...await problemsIn(page, `${path}: ${name}`, `[role="${role}"]`));
    }
    expect(found).toEqual([]);
  });
}

test('the app can be used with the keyboard alone', async ({ browser }) => {
  const ana = await newPerson('Ana Lee');
  await ana.api('POST', '/projects', { name: 'Garden' });
  const page = await openAs(browser, ana, '/dashboard/workspace');
  await expect(page.getByRole('link', { name: 'Garden' })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to the content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  const link = page.getByRole('link', { name: 'Garden' });
  await expect(async () => {
    await page.keyboard.press('Tab');
    await expect(link).toBeFocused({ timeout: 100 });
  }).toPass();
  expect(await link.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe('solid');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Garden' })).toBeVisible();

  // A window takes the keyboard, and gives it back.
  const open = page.getByRole('button', { name: 'New task' }).first();
  await open.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog').getByLabel('Title')).toBeFocused();
  await page.keyboard.type('Dig');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(open).toBeFocused();
});
