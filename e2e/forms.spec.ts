import { expect, test, type Page } from '@playwright/test';

// What the app needs from its UI library: focus, inputs, and saving on the way out.

const state = (page: Page) =>
  page.evaluate(async () => {
    const path = '/src/state/editor.ts';
    const { title, smoothing, objects, paper, layout, notebookId } = (await import(path)).useEditor.getState();
    return { title, smoothing, texts: objects.map((o: any) => o.text), paper, layout, notebookId };
  });

/** The texts stored for a notebook, not counting drafts. */
const storedTexts = (page: Page, id: string) =>
  page.evaluate(async (id) => {
    const path = '/src/db/db.ts';
    const scene = await (await import(path)).loadScene(id);
    return (scene?.objects ?? []).map((o: any) => o.text);
  }, id);

const newNotebook = async (page: Page, name: string) => {
  await page.locator('.library button.primary').first().click();
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
  await page.waitForSelector('.scene-canvas');
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => (HTMLCanvasElement.prototype.setPointerCapture = () => {}));
  await page.goto('/');
  await page.waitForSelector('.library');
});

test('the new notebook dialog starts in the name, keeps focus inside, and gives it back', async ({ page }) => {
  const opener = page.locator('.library button.primary').first();
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Name')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test('a notebook gets the name, page size and colors picked for it', async ({ page }) => {
  await page.locator('.library button.primary').first().click();
  const dialog = page.getByRole('dialog');
  await page.keyboard.type('Sizes');
  await dialog.getByRole('button', { name: 'Fixed size' }).click();
  await dialog.getByLabel('Page size').selectOption('a5');
  await dialog.locator('input[type=color]').first().fill('#336699');
  await dialog.getByRole('button', { name: 'Create notebook' }).click();
  await page.waitForSelector('.scene-canvas');
  const { title, layout, paper } = await state(page);
  expect([title, layout, paper.color]).toEqual(['Sizes', 'a5', '#336699']);
});

test('the title and the smoothing slider follow what is entered', async ({ page }) => {
  await newNotebook(page, 'First');
  const title = page.getByLabel('Notebook title');
  await title.fill('Second');
  expect((await state(page)).title).toBe('Second');
  await title.press('Escape');
  await expect(title).toHaveValue('First');
  await expect(title).not.toBeFocused();
  await title.fill('Third');
  await title.press('Enter');
  await expect(title).toHaveValue('Third');
  await page.keyboard.press('p');
  await page.getByLabel('Smoothing').fill('0.5');
  await expect(page.locator('.option-value')).toHaveText('50%');
  expect((await state(page)).smoothing).toBe(0.5);
});

for (const way of ['the back button', 'swiping back']) {
  test(`text still being typed is stored when the notebook is left with ${way}`, async ({ page }) => {
    await newNotebook(page, 'Typing');
    const { notebookId } = await state(page);
    await page.keyboard.press('t');
    await page.locator('.scene-canvas').click({ position: { x: 300, y: 300 } });
    const box = page.locator('.text-editor');
    await expect(box).toBeFocused();
    await page.keyboard.type('half a thou');
    // Neither moves the focus out of the text first.
    if (way === 'swiping back') await page.evaluate(() => (location.hash = ''));
    else await page.locator('.back-btn').evaluate((el: HTMLElement) => el.click());
    await page.waitForSelector('.library');
    await expect.poll(() => storedTexts(page, notebookId)).toEqual(['half a thou']);
  });
}

test('an import that does not fit says storage is full, and a wrong file says which to choose', async ({ page }) => {
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });
  const notebook = { id: 'notebook-1', title: 'Big', color: '#c96f5c', createdAt: 1, updatedAt: 1, objectCount: 0 };
  const open = (data: unknown) =>
    page.locator('.library-head input[type=file]').setInputFiles({
      name: 'Big.notes.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(data)),
    });
  await open({ format: 'notes-live', version: 1, notebook, assets: [] });
  await expect(page.locator('.error-banner')).toContainText('Storage is full');
  await open({});
  await expect(page.locator('.error-banner')).toContainText('Choose a .notes.json file');
});
