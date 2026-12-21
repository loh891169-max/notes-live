import { expect, test } from '@playwright/test';

test('the toolbar drags, stands up at a side wall and lies down again in the middle', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /first notebook|^New notebook/ }).click();
  await page.getByRole('button', { name: 'Create notebook' }).click();
  await page.waitForSelector('.canvas-hint');

  const bar = page.locator('.toolbar');
  const grip = page.locator('.toolbar-grip');
  const area = (await page.locator('.canvas-area').boundingBox())!;
  const dragTo = async (x: number, y: number) => {
    const g = (await grip.boundingBox())!;
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 8 });
    await page.mouse.up();
  };

  await dragTo(area.x + 10, area.y + area.height / 2);
  const box = async () => (await bar.boundingBox())!;
  await expect.poll(async () => (await box()).height > (await box()).width).toBe(true);
  let b = await box();
  expect(b.x).toBeGreaterThanOrEqual(area.x);
  expect(b.y + b.height).toBeLessThanOrEqual(area.y + area.height);

  await dragTo(area.x + area.width / 2, area.y + 100);
  await expect.poll(async () => (await box()).width > (await box()).height).toBe(true);
  b = await box();
  expect(b.y).toBeLessThan(area.y + 200);

  // Tools still work after moving.
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Text', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('after flipping at the bottom corner the toolbar follows the pointer up at once, at half speed', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /first notebook|^New notebook/ }).click();
  await page.getByRole('button', { name: 'Create notebook' }).click();
  await page.waitForSelector('.canvas-hint');

  const bar = page.locator('.toolbar');
  const area = (await page.locator('.canvas-area').boundingBox())!;
  const g = (await page.locator('.toolbar-grip').boundingBox())!;
  const bottom = area.y + area.height - 20;
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  await page.mouse.move(area.x + 10, bottom, { steps: 8 });
  // Upright and pushed up off the bottom edge.
  await expect.poll(async () => (await bar.boundingBox())!.height > (await bar.boundingBox())!.width).toBe(true);
  const pushed = (await bar.boundingBox())!.y;

  await page.mouse.move(area.x + 10, bottom - 60, { steps: 6 });
  await expect.poll(async () => pushed - (await bar.boundingBox())!.y).toBeGreaterThan(25);
  await page.mouse.up();
});

test('flipping back from upright keeps the toolbar under the pointer', async ({ page }) => {
  // Tall enough that the upright bar is shorter than the area, like an iPad in portrait.
  await page.setViewportSize({ width: 1024, height: 1366 });
  await page.goto('/');
  await page.getByRole('button', { name: /first notebook|^New notebook/ }).click();
  await page.getByRole('button', { name: 'Create notebook' }).click();
  await page.waitForSelector('.canvas-hint');

  const bar = page.locator('.toolbar');
  const area = (await page.locator('.canvas-area').boundingBox())!;
  const g = (await page.locator('.toolbar-grip').boundingBox())!;
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  // Upright at the bottom corner, so the bar is pushed up and grabbed far down its length.
  await page.mouse.move(area.x + 10, area.y + area.height - 20, { steps: 8 });
  await expect.poll(async () => (await bar.boundingBox())!.height > (await bar.boundingBox())!.width).toBe(true);

  const px = area.x + area.width / 2;
  const py = area.y + area.height / 2;
  await page.mouse.move(px, py, { steps: 8 });
  await expect.poll(async () => (await bar.boundingBox())!.width > (await bar.boundingBox())!.height).toBe(true);
  const b = (await bar.boundingBox())!;
  expect(px).toBeGreaterThanOrEqual(b.x);
  expect(px).toBeLessThanOrEqual(b.x + b.width);
  expect(py).toBeGreaterThanOrEqual(b.y);
  expect(py).toBeLessThanOrEqual(b.y + b.height);
  await page.mouse.up();
});

test('after flipping back at the right wall the grip catches up with the pointer', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /first notebook|^New notebook/ }).click();
  await page.getByRole('button', { name: 'Create notebook' }).click();
  await page.waitForSelector('.canvas-hint');

  const grip = page.locator('.toolbar-grip');
  const area = (await page.locator('.canvas-area').boundingBox())!;
  const g = (await grip.boundingBox())!;
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  const py = area.y + 200;
  await page.mouse.move(area.x + area.width - 20, py, { steps: 8 });
  // Lies down again still near the wall, so the bar is pushed left of the pointer.
  await page.mouse.move(area.x + area.width * 0.7, py, { steps: 4 });
  const px = area.x + area.width * 0.3;
  await page.mouse.move(px, py, { steps: 20 });
  const b = (await grip.boundingBox())!;
  expect(px).toBeGreaterThanOrEqual(b.x - 2);
  expect(px).toBeLessThanOrEqual(b.x + b.width + 2);
  await page.mouse.up();
});
