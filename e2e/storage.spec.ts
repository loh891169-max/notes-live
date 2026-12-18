import { expect, test, type Page } from '@playwright/test';

// Counts requests for persistent storage, with the browser answering "not yet".
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).asked = 0;
    Object.defineProperty(navigator, 'storage', {
      value: { persisted: async () => false, persist: async () => ++(window as any).asked > 0 },
    });
  });
});

const asked = (page: Page) => page.evaluate(() => (window as any).asked as number);

const strokes = (page: Page) =>
  page.evaluate(async () => {
    const db = await import('/src/db/db.ts' as string);
    const [notebook] = await db.listNotebooks();
    return (await db.loadScene(notebook.id)).objects.length as number;
  });

test('asks to keep notes only while some are not on GitHub, and they survive a reload', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /first notebook/ }).click();
  await page.getByRole('button', { name: 'Create notebook' }).click();
  await page.waitForSelector('.canvas-hint');
  // Nothing to lose yet.
  expect(await asked(page)).toBe(0);

  const box = (await page.locator('.scene-canvas').boundingBox())!;
  for (const y of [200, 300]) {
    await page.mouse.move(box.x + 200, box.y + y);
    await page.mouse.down();
    await page.mouse.move(box.x + 500, box.y + y, { steps: 5 });
    await page.mouse.up();
    await expect(page.locator('.save-status')).toContainText('Saved');
  }
  await expect.poll(() => asked(page)).toBe(1);

  await page.reload();
  await page.waitForSelector('.scene-canvas');
  expect(await strokes(page)).toBe(2);
  await expect.poll(() => asked(page)).toBe(1);

  // Pretend this notebook was just uploaded: nothing is left that only lives here.
  await page.evaluate(async () => {
    const db = await import('/src/db/db.ts' as string);
    const { contentHash } = await import('/src/lib/sync.ts' as string);
    const [notebook] = await db.listNotebooks();
    const hash = await contentHash(notebook, await db.loadScene(notebook.id));
    localStorage.setItem('notes-live-sync', JSON.stringify({ [notebook.id]: { sha: 'x', hash } }));
  });
  expect(await page.evaluate(async () => (await import('/src/lib/sync.ts' as string)).hasUnpushed())).toBe(false);
  await page.reload();
  await page.waitForSelector('.scene-canvas');
  await page.waitForTimeout(500);
  expect(await asked(page)).toBe(0);
});
