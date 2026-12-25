import { expect, newPerson, openAs, test } from './helpers';

test('a new person sees how to start, without an empty GitHub profile', async ({ browser }) => {
  const app = await openAs(browser, await newPerson('Ana Lee'));
  await expect(app.getByRole('heading', { name: /, Ana$/ })).toBeVisible();
  await expect(app.getByText('No open tasks for you.')).toBeVisible();
  await expect(app.getByText('No meetings planned.')).toBeVisible();
  await expect(app.getByRole('button', { name: 'Connect GitHub' })).toBeVisible();
  await expect(app.getByText('followers')).toBeHidden();
  await app.getByRole('link', { name: 'Create a project' }).click();
  await expect(app.getByRole('dialog', { name: 'Add a project' })).toBeVisible();
});

test('it shows my open tasks, the late one first, and opens it', async ({ browser }) => {
  const ana = await newPerson('Ana Lee');
  const project = await ana.api('POST', '/projects', { name: 'Garden' });
  const id = project.id || project._id;
  const step = project.steps[0]._id || project.steps[0].id;
  for (const task of [{ title: 'Water', dueDate: '2099-01-01' }, { title: 'Dig', dueDate: '2020-01-01' }, { title: 'Eat', status: 'Done' }]) {
    await ana.api('POST', `/projects/${id}/steps/${step}/tasks`, { ...task, assignedTo: ana.uid });
  }
  const app = await openAs(browser, ana);
  await expect(app.getByText('2 open tasks for you, 1 late.')).toBeVisible();
  const titles = app.getByRole('link').filter({ hasText: /Garden/ }).locator('.font-medium.block');
  await expect(titles).toHaveText(['Dig', 'Water']);
  await expect(app.getByText('1 of 3 done')).toBeVisible();
  await app.getByText('Dig', { exact: true }).click();
  await expect(app.getByRole('dialog')).toContainText('Dig');
});

test('it says when the server does not answer', async ({ browser }) => {
  const app = await openAs(browser, await newPerson('Ana Lee'));
  await app.evaluate(() => localStorage.clear());
  await app.context().route('**/api/projects', (route) => route.fulfill({ status: 503, json: { message: 'no' } }));
  await app.reload();
  await expect(app.getByText('Your projects could not be loaded.')).toBeVisible({ timeout: 20_000 });
});
