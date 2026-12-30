import { expect, newPerson, openAs, type Person, problemsOf, test } from './helpers';
import { twoPeople } from './people';

const NOTES = '/dashboard/notes';
const makeNote = (person: Person, title: string, more = {}) => person.api('POST', '/notes', { title, content: [], ...more });
const TEXT = '.bn-editor[contenteditable="true"]';

test('write a note, find it, pin it, copy it, delete it', async ({ browser }) => {
  const ana = await newPerson('Ana Lee');
  const app = await openAs(browser, ana, NOTES);
  await expect(app.getByText('No notes yet. Write a note, or draw on a canvas.')).toBeVisible();
  await app.getByRole('button', { name: 'New note' }).click();
  await app.getByRole('textbox', { name: 'Title' }).fill('Garden plan');
  await app.locator(TEXT).click();
  await app.keyboard.type('Tomatoes need sun');
  await expect(app.getByText('Saved', { exact: true })).toBeVisible();
  await expect.poll(async () => JSON.stringify(await ana.api('GET', '/notes'))).toContain('Tomatoes need sun');

  await app.reload();
  const list = app.getByRole('navigation', { name: 'Notes' });
  await list.getByRole('searchbox').fill('nothing like this');
  await expect(list.getByText('Nothing found for “nothing like this”.')).toBeVisible();
  await list.getByRole('searchbox').fill('tomatoes');
  await list.getByRole('button', { name: /^Garden plan/ }).click();
  await expect(app.locator(TEXT)).toContainText('Tomatoes need sun');
  await list.getByRole('searchbox').fill('');

  await list.getByRole('button', { name: 'More for Garden plan' }).click();
  await app.getByRole('menuitem', { name: 'Pin' }).click();
  await expect(list.getByRole('img', { name: 'Pinned' })).toBeVisible();
  await list.getByRole('button', { name: 'More for Garden plan' }).click();
  await app.getByRole('menuitem', { name: 'Duplicate' }).click();
  await expect(app.getByRole('textbox', { name: 'Title' })).toHaveValue('Garden plan (Copy)');
  await expect(app.locator(TEXT)).toContainText('Tomatoes need sun');

  await list.getByRole('button', { name: 'More for Garden plan (Copy)' }).click();
  await app.getByRole('menuitem', { name: 'Delete' }).click();
  await app.getByRole('alertdialog').getByRole('checkbox').check();
  await app.getByRole('alertdialog').getByRole('button', { name: 'Confirm' }).click();
  await expect(list.getByRole('button', { name: /^Garden plan \(Copy\)/ })).toHaveCount(0);
  expect(await ana.api('GET', '/notes')).toHaveLength(1);
  expect(problemsOf(app)).toEqual([]);
});

test('folders: make, rename, move notes in and out, delete', async ({ browser }) => {
  const ana = await newPerson('Ana Lee');
  await makeNote(ana, 'Seeds');
  const app = await openAs(browser, ana, NOTES);
  const dialog = app.getByRole('dialog');
  await app.getByRole('button', { name: 'Folder', exact: true }).click();
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Spring');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(app.getByRole('button', { name: 'Spring 0' })).toBeVisible();
  // The same name again: said, and what was typed is still there.
  await app.getByRole('button', { name: 'Folder', exact: true }).click();
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Spring');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(app.getByText('You already have a folder with this name')).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Summer');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(app.getByRole('button', { name: 'Summer 0' })).toBeVisible();

  const note = (await app.getByRole('button', { name: /^Seeds/ }).boundingBox())!;
  const folder = (await app.getByRole('button', { name: 'Spring 0' }).boundingBox())!;
  await app.mouse.move(note.x + 40, note.y + 15);
  await app.mouse.down();
  await app.mouse.move(folder.x + 40, folder.y + 15, { steps: 10 });
  await app.mouse.up();
  await expect(app.getByRole('button', { name: 'Spring 1' })).toBeVisible();
  await app.getByRole('button', { name: 'More for Seeds' }).click();
  await app.getByRole('menuitem', { name: 'Move to folder' }).press('ArrowRight');
  await app.getByRole('menuitem', { name: 'Summer' }).press('Enter');
  await expect(app.getByRole('button', { name: 'Summer 1' })).toBeVisible();

  await app.getByRole('button', { name: 'More for the folder Summer' }).click();
  await app.getByRole('menuitem', { name: 'Rename' }).click();
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Autumn');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await app.getByRole('button', { name: 'More for the folder Autumn' }).click();
  await app.getByRole('menuitem', { name: 'Delete folder' }).click();
  await app.getByRole('alertdialog').getByRole('checkbox').check();
  await app.getByRole('alertdialog').getByRole('button', { name: 'Confirm' }).click();
  await expect(app.getByRole('button', { name: /^Autumn/ })).toHaveCount(0);
  await expect(app.getByRole('button', { name: /^Seeds/ })).toHaveCount(0);
});

test('two people in one note: they see each other write, and lose it when it is taken back', async ({ browser }) => {
  const { ana, ben } = await twoPeople();
  const note = await makeNote(ana, 'Shared list');
  const anaApp = await openAs(browser, ana, `${NOTES}?note=${note.id}`);
  await anaApp.getByRole('button', { name: 'Share', exact: true }).click();
  const dialog = anaApp.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Person' }).click();
  await anaApp.getByRole('option', { name: 'Ben Ray' }).click();
  await dialog.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(dialog.getByRole('region', { name: 'People with access' })).toContainText('Ben Ray');

  const benApp = await openAs(browser, ben, `${NOTES}?note=${note.id}`);
  await expect(benApp.getByText('Read only')).toBeVisible();
  await expect(benApp.getByRole('textbox', { name: 'Title' })).not.toBeEditable();
  await dialog.getByRole('combobox', { name: 'What Ben Ray can do' }).click();
  await anaApp.getByRole('option', { name: 'Can edit' }).click();
  await expect(benApp.locator(TEXT)).toBeVisible({ timeout: 15_000 });
  await dialog.getByRole('button', { name: 'Close' }).click();
  await benApp.locator(TEXT).click();
  await benApp.keyboard.type('Bread');
  await expect(anaApp.locator(TEXT)).toContainText('Bread');
  await anaApp.locator(TEXT).click();
  await anaApp.keyboard.type(' and butter');
  await expect(benApp.locator(TEXT)).toContainText('butter');

  // One name for Ana on Ben's page: at the cursor while Ana writes, at the line afterwards.
  const line = benApp.locator('[data-collab-name="Ana Lee"]');
  const nameAtLine = () => line.evaluate((el) => getComputedStyle(el, '::before').display);
  const nameAtCursor = line.locator('.bn-collaboration-cursor__base[data-active]');
  await expect(async () => {
    await anaApp.keyboard.type('.');
    await expect(nameAtCursor).toHaveCount(1, { timeout: 500 });
    expect(await nameAtLine()).toBe('none');
  }).toPass({ timeout: 15_000 });
  await expect(nameAtCursor).toHaveCount(0);
  expect(await nameAtLine()).toBe('block');

  await anaApp.getByRole('button', { name: 'Share', exact: true }).click();
  await dialog.getByRole('button', { name: 'Remove Ben Ray' }).click();
  await expect(benApp.locator(TEXT)).toHaveCount(0, { timeout: 15_000 });
});

test('a note that is not there, and a list that could not be loaded', async ({ browser }) => {
  const { ana, ben } = await twoPeople();
  const note = await makeNote(ana, 'Private');
  const app = await openAs(browser, ben, `${NOTES}?note=${note.id}`);
  await expect(app.getByText('This note was deleted, or it is not shared with you.')).toBeVisible();
  const broken = await openAs(browser, ana, NOTES, {}, (page) =>
    page.context().route('**/api/notes', (route) => route.fulfill({ status: 503, json: { message: 'The server is busy' } })));
  await expect(broken.getByRole('alert')).toContainText('The server is busy', { timeout: 20_000 });
  await broken.context().unroute('**/api/notes');
  await broken.getByRole('button', { name: 'Try again' }).click();
  await expect(broken.getByRole('button', { name: /^Private/ })).toBeVisible();
});

test('without internet: writing goes on, and arrives later', async ({ browser }) => {
  const ana = await newPerson('Ana Lee');
  const note = await makeNote(ana, 'On the train');
  const app = await openAs(browser, ana, `${NOTES}?note=${note.id}`);
  await app.locator(TEXT).click();
  await app.keyboard.type('Before.');
  await expect(app.getByText('Saved', { exact: true })).toBeVisible();
  await app.context().setOffline(true);
  await app.keyboard.type(' In the tunnel.');
  await app.getByRole('textbox', { name: 'Title' }).fill('In the tunnel');
  await expect(app.getByText('Saved on this device', { exact: true })).toBeVisible({ timeout: 15_000 });
  await app.context().setOffline(false);
  await expect.poll(async () => JSON.stringify(await ana.api('GET', `/notes/${note.id}`)), { timeout: 20_000 }).toContain('In the tunnel.');
  expect((await ana.api('GET', `/notes/${note.id}`)).title).toBe('In the tunnel');
});

test('a line becomes a task, and a task can be linked', async ({ browser }) => {
  const ana = await newPerson('Ana Lee');
  await ana.api('POST', '/projects', { name: 'Garden' });
  const note = await makeNote(ana, 'Ideas');
  const app = await openAs(browser, ana, `${NOTES}?note=${note.id}`);
  await app.locator(TEXT).click();
  await app.keyboard.type('Buy a hose');
  await app.getByRole('button', { name: 'Make a task from this line' }).click();
  await app.getByRole('dialog').getByRole('option', { name: 'Garden' }).click();
  await expect(app.getByText('Task created')).toBeVisible();
  await app.getByRole('button', { name: 'Link a task' }).click();
  await expect(app.getByRole('dialog').getByText('Type at least 3 letters.')).toBeVisible();
  await app.getByRole('dialog').getByRole('combobox').fill('hose');
  await app.getByRole('dialog').getByRole('option', { name: /Buy a hose/ }).click();
  await expect(app.locator(`${TEXT} a[href*="task="]`)).toBeVisible();
});

test('a canvas: two people draw on it', async ({ browser }) => {
  const { ana, ben } = await twoPeople();
  const anaApp = await openAs(browser, ana, NOTES);
  await anaApp.getByRole('button', { name: 'Canvas', exact: true }).click();
  await anaApp.getByRole('textbox', { name: 'Canvas title' }).fill('Sketch');
  await anaApp.getByRole('textbox', { name: 'Canvas title' }).press('Tab');
  await expect(anaApp.getByRole('button', { name: /^Sketch/ })).toBeVisible();
  const [canvas] = await ana.api('GET', '/notes');
  await ana.api('POST', `/notes/${canvas.id}/share`, { userId: ben.uid, role: 'editor' });
  const benApp = await openAs(browser, ben, `${NOTES}?note=${canvas.id}`);
  await expect(benApp.locator('canvas.interactive')).toBeVisible({ timeout: 20_000 });
  const drawing = benApp.locator('canvas.static');
  const pixels = () => drawing.evaluate((element: HTMLCanvasElement) => element.toDataURL());
  const before = await pixels();

  await anaApp.keyboard.press('t');
  await anaApp.locator('canvas.interactive').click({ position: { x: 300, y: 200 } });
  await anaApp.keyboard.type('Pond goes here');
  await anaApp.keyboard.press('Escape');
  await expect.poll(pixels).not.toBe(before);
  // The words can be found in the list, by both.
  await expect.poll(async () => JSON.stringify(await ben.api('GET', '/notes')), { timeout: 15_000 }).toContain('Pond goes here');
});
