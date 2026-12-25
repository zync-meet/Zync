import type { Page } from '@playwright/test';
import { expect, newPerson, openAs, type Person, problemsOf, test } from './helpers';

const HOME = '/dashboard/workspace';
const pageOf = (project: { id: string }) => `${HOME}/project/${project.id}`;
const confirmWith = async (page: Page, text: string) => {
  const box = page.getByRole('alertdialog');
  await box.getByLabel(text).check();
  await box.getByRole('button', { name: 'Confirm' }).click();
};
const toServer = (url: URL) => url.pathname.startsWith('/api/');
/** Ana and Ben are in one team, so Ana can invite Ben. */
const twoPeople = async () => {
  const [ana, ben] = await Promise.all([newPerson('Ana Lee'), newPerson('Ben Ray')]);
  const team = await ana.api('POST', '/teams/create', { name: 'Garden team', type: 'Other' });
  await ben.api('POST', '/teams/join', { inviteCode: team.inviteCode });
  await ana.api('POST', `/teams/${team.id}/accept-member`, { userId: ben.uid });
  return { ana, ben };
};
const join = async (ana: Person, ben: Person, project: { id: string }) => {
  const chatId = [ana.uid, ben.uid].sort().join('_');
  const sent = await ana.api('POST', `/chat/${chatId}/messages`, { clientId: crypto.randomUUID(), type: 'project-invite', projectId: project.id });
  await ben.api('POST', `/chat/messages/${sent.id}/join`);
};

test('the first project: only a name, then settings, then deleted', async ({ browser }) => {
  const app = await openAs(browser, await newPerson('Ana Lee'), HOME);
  await expect(app.getByText('No projects yet')).toBeVisible();
  await app.getByRole('button', { name: 'Create your first project' }).click();
  const dialog = app.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Create project' })).toBeDisabled();
  await expect(dialog.getByLabel('Write a first plan with AI')).toBeDisabled();
  await dialog.getByLabel('Name').fill('Garden');
  await dialog.getByRole('button', { name: 'Create project' }).click();
  await expect(app.getByRole('heading', { name: 'Garden' })).toBeVisible();
  await expect(app).toHaveURL(/\/project\/[0-9a-f]{24}$/);

  await app.locator('header').getByRole('button', { name: 'Settings' }).click();
  await dialog.getByLabel('Name').fill('Big garden');
  await dialog.getByLabel('Description').fill('All about plants');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(app.getByText('Saved', { exact: true })).toBeVisible();
  await app.reload();
  await expect(app.getByRole('heading', { name: 'Big garden' })).toBeVisible();
  await expect(app.getByText('All about plants')).toBeVisible();

  await app.locator('header').getByRole('button', { name: 'Settings' }).click();
  await dialog.getByRole('button', { name: 'Delete project' }).click();
  await confirmWith(app, 'Yes, delete this project');
  await expect(app.getByText('No projects yet')).toBeVisible();
  expect(problemsOf(app)).toEqual([]);
});

test('AI plans the project from its description', async ({ browser }) => {
  const app = await openAs(browser, await newPerson('Ana Lee'), '/new-project');
  const dialog = app.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Garden');
  await dialog.getByLabel('What is it about?').fill('A page that says when to water plants');
  await dialog.getByLabel('Write a first plan with AI').check();
  await dialog.getByRole('button', { name: 'Create project' }).click();
  await expect(app.getByRole('heading', { name: 'Garden' })).toBeVisible();
  await app.getByRole('tab', { name: 'Plan' }).click();
  await expect(app.getByText('A small web app with one server.')).toBeVisible();
  await expect(app.getByText('GET /plants')).toBeVisible();
  await expect(app.getByText('Relationships')).toBeHidden();
  await app.getByRole('link', { name: 'Open the map' }).click();
  await expect(app.getByRole('heading', { name: 'Architecture' })).toBeVisible();
});

test('a project is made even when the AI fails', async ({ browser }) => {
  const app = await openAs(browser, await newPerson('Ana Lee'), '/new-project');
  const dialog = app.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Garden');
  await dialog.getByLabel('What is it about?').fill('AI-IS-DOWN');
  await dialog.getByLabel('Write a first plan with AI').check();
  await dialog.getByRole('button', { name: 'Create project' }).click();
  await expect(app.getByText(/The project is ready, but without a plan. The AI did not answer/)).toBeVisible();
  await app.getByRole('tab', { name: 'Plan' }).click();
  await expect(app.getByText('No plan yet')).toBeVisible();
  await expect(app.getByRole('button', { name: 'Plan it with AI' })).toBeEnabled();
});

test('two people: invite, join, see changes at once, be removed', async ({ browser }) => {
  const { ana, ben } = await twoPeople();
  const project = await ana.api('POST', '/projects', { name: 'Garden' });
  const [anaApp, benApp] = await Promise.all([openAs(browser, ana, pageOf(project)), openAs(browser, ben, pageOf(project))]);
  await expect(benApp.getByText('You are not in this project')).toBeVisible();

  await anaApp.locator('header').getByRole('button', { name: 'People' }).click();
  const people = anaApp.getByRole('dialog');
  await people.getByRole('listitem').filter({ hasText: 'Ben Ray' }).getByRole('button', { name: 'Invite' }).click();
  await expect(people.getByRole('button', { name: 'Invited' })).toBeVisible();

  await benApp.goto(`/dashboard/chat?with=${ana.uid}`);
  await benApp.getByRole('button', { name: /Accept|Join/ }).first().click();
  await expect(people.getByRole('list', { name: 'In the project' })).toContainText('Ben Ray');
  await benApp.goto(pageOf(project));
  await expect(benApp.getByRole('heading', { name: 'Garden' })).toBeVisible();
  await expect(benApp.locator('header').getByRole('button', { name: 'People' })).toBeVisible();
  // Settings of the project are for its owner; the menu of the app has its own.
  await expect(benApp.locator('header').getByRole('button', { name: 'Settings' })).toHaveCount(0);

  await ana.api('PATCH', `/projects/${project.id}`, { name: 'Vegetable garden' });
  await expect(benApp.getByRole('heading', { name: 'Vegetable garden' })).toBeVisible();

  await people.getByRole('listitem').filter({ hasText: 'Ben Ray' }).getByRole('button', { name: 'Remove' }).click();
  await confirmWith(anaApp, 'Yes, remove this person');
  await expect(benApp.getByText('You are not in this project')).toBeVisible();
});

test('a member can leave', async ({ browser }) => {
  const { ana, ben } = await twoPeople();
  const project = await ana.api('POST', '/projects', { name: 'Garden' });
  await join(ana, ben, project);
  const app = await openAs(browser, ben, HOME);
  await expect(app.getByText('Shared with you', { exact: true })).toBeVisible();
  await app.getByRole('link', { name: 'Garden' }).click();
  await app.locator('header').getByRole('button', { name: 'People' }).click();
  await app.getByRole('dialog').getByRole('button', { name: 'Leave' }).click();
  await confirmWith(app, 'Yes, I want to leave');
  await expect(app.getByText('No projects yet')).toBeVisible();
});

test('a wrong link, and an old link', async ({ browser }) => {
  const ana = await newPerson('Ana Lee');
  const app = await openAs(browser, ana, `${HOME}/project/65f0c1aa65f0c1aa65f0c1aa`);
  await expect(app.getByText('This project does not exist')).toBeVisible();
  const project = await ana.api('POST', '/projects', { name: 'Garden' });
  await app.goto(`/projects/${project.id}`);
  await expect(app.getByRole('heading', { name: 'Garden' })).toBeVisible();
  await expect(app).toHaveURL(new RegExp(pageOf(project)));
});

test('without internet: known projects stay, unknown ones say why', async ({ browser }) => {
  const ana = await newPerson('Ana Lee');
  const [known, unknown] = [await ana.api('POST', '/projects', { name: 'Garden' }), await ana.api('POST', '/projects', { name: 'Kitchen' })];
  const app = await openAs(browser, ana, pageOf(known));
  await expect(app.getByRole('heading', { name: 'Garden' })).toBeVisible();
  await app.context().route(toServer, (route) => route.abort());
  await app.reload();
  await expect(app.getByRole('heading', { name: 'Garden' })).toBeVisible();
  await app.goto(pageOf(unknown));
  await expect(app.getByRole('alert')).toContainText('Could not reach the server');
  await app.context().unroute(toServer);
  await app.getByRole('button', { name: 'Try again' }).click();
  await expect(app.getByRole('heading', { name: 'Kitchen' })).toBeVisible();
});

test('repositories from GitHub become projects, and refusals are named', async ({ browser }) => {
  const app = await openAs(browser, await newPerson('Ana Lee'), HOME);
  await app.getByRole('button', { name: 'Add project' }).click();
  await app.getByRole('tab', { name: 'From GitHub' }).click();
  await expect(app.getByRole('dialog').getByRole('button', { name: 'Connect GitHub' })).toBeVisible();

  await app.context().route('**/api/users/me', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ json: { ...(await response.json()), githubIntegration: { connected: true, username: 'ana-gh' } } });
  });
  const repo = (id: number, name: string) => ({ id, name, full_name: `ana-gh/${name}`, owner: 'ana-gh', private: id === 1, description: '' });
  await app.context().route('**/api/github/user-repos*', (route) => route.fulfill({ json: { repos: [repo(1, 'shop'), repo(2, 'blog')] } }));
  await app.context().route('**/api/projects', (route) =>
    route.request().postDataJSON()?.name === 'blog' ? route.fulfill({ status: 409, json: { message: 'This repository is already in a project' } }) : route.fallback());
  await app.context().route('**/api/projects/sync', (route) => route.fulfill({ json: { changed: false } }));
  await app.evaluate(() => localStorage.clear());
  await app.goto(`${HOME}?action=create_project`);
  const dialog = app.getByRole('dialog');
  await dialog.getByRole('tab', { name: 'From GitHub' }).click();
  await dialog.getByLabel('ana-gh/shop').check();
  await dialog.getByLabel('ana-gh/blog').check();
  await dialog.getByRole('button', { name: 'Add 2 projects' }).click();
  await expect(app.getByText('Not added: blog. This repository is already in a project')).toBeVisible();
  await expect(dialog.getByLabel('ana-gh/shop')).toHaveCount(0);
  await app.keyboard.press('Escape');
  await expect(app.getByText('ana-gh/shop')).toBeVisible();
});
