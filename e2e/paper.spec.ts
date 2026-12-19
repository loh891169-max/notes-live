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

const draw = async (page: Page, y: number) => {
  const box = (await page.locator('.scene-canvas').boundingBox())!;
  await page.mouse.move(box.x + 200, box.y + y);
  await page.mouse.down();
  await page.mouse.move(box.x + 500, box.y + y, { steps: 5 });
  await page.mouse.up();
};

for (const layout of ['Infinite canvas', 'Fixed size']) {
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
  await create(page, 'Fixed size', 'Full grid');
  await page.getByLabel('Notebook title').fill('Renamed');
  await page.keyboard.press('Enter');
  await expect(page.locator('.save-status')).toContainText('Saved');
  await page.reload();
  await page.waitForSelector('.canvas-hint');
  await expect.poll(() => count(page, '#ff8800')).toBeGreaterThan(1000);
  expect(await count(page, '#1c2740')).toBeGreaterThan(100_000);
});

test('the background can be changed later, and the library preview follows', async ({ page }) => {
  await create(page, 'Infinite canvas', 'Plain');
  await draw(page, 200);
  await page.getByRole('button', { name: 'Page and colors' }).click();
  await page.getByRole('group', { name: 'Background' }).getByRole('button', { name: 'Mint' }).click();
  await expect.poll(() => count(page, '#e6f2e6')).toBeGreaterThan(100_000);
  await page.getByRole('button', { name: 'Close' }).click();
  // Drawing uses a kept copy of the page, which must not be the old colour.
  await draw(page, 300);
  expect(await count(page, '#1c2740')).toBe(0);
  // Only the look changes after this, so it has to be saved by itself.
  await page.getByRole('button', { name: 'Page and colors' }).click();
  await page.getByRole('group', { name: 'Background' }).getByRole('button', { name: 'Sky' }).click();
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Back to notebooks' }).click();
  const corner = await page.locator('.cover img').evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const ctx = Object.assign(document.createElement('canvas'), { width: 480, height: 360 }).getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    return [...ctx.getImageData(3, 3, 1, 1).data];
  });
  // #e4eef8, give or take JPEG rounding.
  [228, 238, 248].forEach((v, i) => expect(Math.abs(corner[i] - v)).toBeLessThan(4));
  await page.locator('.cover').click();
  await page.waitForSelector('.scene-canvas');
  await expect.poll(() => count(page, '#e4eef8')).toBeGreaterThan(100_000);
});

test('one stroke color can be changed everywhere, then undone', async ({ page }) => {
  await create(page, 'Infinite canvas', 'Plain');
  await draw(page, 200);
  await draw(page, 260);
  await page.getByRole('button', { name: 'Red ink' }).click();
  await draw(page, 320);
  await page.getByRole('button', { name: 'Page and colors' }).click();
  await page.getByRole('group', { name: 'Change stroke color' }).getByRole('button', { name: 'Black' }).click();
  await page.getByLabel('Custom stroke color').fill('#00ff00');
  await page.getByRole('button', { name: 'Change 2 strokes' }).click();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect.poll(() => count(page, '#00ff00')).toBeGreaterThan(100);
  expect(await count(page, '#dadada')).toBe(0);
  expect(await count(page, '#d64545')).toBeGreaterThan(50);
  await page.getByRole('button', { name: /^Undo/ }).click();
  await expect.poll(() => count(page, '#00ff00')).toBe(0);
  expect(await count(page, '#dadada')).toBeGreaterThan(100);
});

test('the floating bars never cover each other', async ({ page }) => {
  await create(page, 'Fixed size', 'Plain');
  await draw(page, 200);
  for (const width of [375, 834, 1120, 1194, 1366, 1500]) {
    await page.setViewportSize({ width, height: 834 });
    const [tools, options, zoom] = await Promise.all(
      ['.toolbar', '.tool-options', '.zoom-controls'].map(async (bar) => (await page.locator(bar).boundingBox())!),
    );
    const apart = (a: typeof tools, b: typeof tools) =>
      a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
    expect(apart(tools, zoom), `undo is reachable at ${width}px`).toBe(true);
    expect(apart(tools, options), `options clear the toolbar at ${width}px`).toBe(true);
  }
});

test('a fixed size picked from the list is kept on the notebook', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /first notebook|^New notebook/ }).click();
  await page.getByRole('button', { name: 'Fixed size' }).click();
  await page.getByLabel('Page size').selectOption('square');
  await page.getByRole('button', { name: 'Create notebook' }).click();
  await page.waitForSelector('.canvas-hint');
  await page.goBack();
  await expect(page.locator('.card-sub')).toContainText('Square');
});
