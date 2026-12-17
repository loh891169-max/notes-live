import { expect, test, type Page } from '@playwright/test';

/** How many pixels of exactly this colour the canvas shows. */
const count = (page: Page, hex: string) =>
  page.evaluate((hex) => {
    const canvas = document.querySelector<HTMLCanvasElement>('.scene-canvas')!;
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    let n = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] === r && data[i + 1] === g && data[i + 2] === b) n++;
    return n;
  }, hex);

const create = async (page: Page, layout: string, pattern: string) => {
  await page.goto('/');
  await page.getByRole('button', { name: /first notebook|^New notebook/ }).click();
  await page.getByRole('button', { name: layout }).click();
  await page.getByRole('button', { name: pattern }).click();
  await page.getByRole('group', { name: 'Background' }).getByRole('button', { name: 'Navy' }).click();
  if (pattern !== 'Plain') await page.getByLabel('Custom grid color').fill('#ff8800');
  await page.getByRole('button', { name: 'Create notebook' }).click();
  await page.waitForSelector('.canvas-hint');
};

for (const layout of ['Infinite canvas', 'A4 pages']) {
  test(`${layout}: lines cover more than dots, and plain has none`, async ({ page }) => {
    const seen: Record<string, number> = {};
    for (const pattern of ['Plain', 'Dot grid', 'Full grid']) {
      await create(page, layout, pattern);
      await expect.poll(() => count(page, '#1c2740')).toBeGreaterThan(100_000);
      seen[pattern] = await count(page, '#ff8800');
    }
    expect(seen.Plain).toBe(0);
    expect(seen['Dot grid']).toBeGreaterThan(100);
    expect(seen['Full grid']).toBeGreaterThan(seen['Dot grid'] * 5);
  });
}

test('the page look survives an edit and a reload', async ({ page }) => {
  await create(page, 'A4 pages', 'Full grid');
  await page.getByLabel('Notebook title').fill('Renamed');
  await page.keyboard.press('Enter');
  await expect(page.locator('.save-status')).toContainText('Saved');
  await page.reload();
  await page.waitForSelector('.canvas-hint');
  await expect.poll(() => count(page, '#ff8800')).toBeGreaterThan(1000);
  expect(await count(page, '#1c2740')).toBeGreaterThan(100_000);
});
