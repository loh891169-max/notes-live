import { expect, test, type Page } from '@playwright/test';

const WIDE = { width: 1194, height: 834 };
/** iPad upright, then the panes it can be split into. */
const PANES = [[834, 1194], [504, 1194], [375, 1194], [320, 1194], [320, 834], [592, 834]].map(([width, height]) => ({ width, height }));

const expose = (page: Page) =>
  page.evaluate(async () => {
    const path = '/src/state/editor.ts';
    (window as any).editor = (await import(path)).useEditor;
  });

/** The camera, once the canvas has taken the window's size, less the 56px top bar. */
async function cameraAt(page: Page, { width, height }: { width: number; height: number }) {
  await expect.poll(() => page.evaluate(() => (window as any).editor.getState().viewport)).toEqual({ w: width, h: height - 56 });
  return page.evaluate(() => (window as any).editor.getState().camera as { x: number; y: number; zoom: number });
}

async function create(page: Page, kind: string) {
  await page.setViewportSize(WIDE);
  await page.goto('/');
  await page.getByRole('button', { name: /first notebook|^New notebook/ }).click();
  await page.getByRole('button', { name: kind }).click();
  await page.getByRole('button', { name: 'Create notebook' }).click();
  await page.waitForSelector('.canvas-hint');
  await expose(page);
}

test('the page stays whole, centred and sharp as the iPad turns and splits, and comes back as it was', async ({ page }) => {
  await create(page, 'Fixed size');
  const before = await cameraAt(page, WIDE);
  for (const size of PANES) {
    await page.setViewportSize(size);
    const { x, zoom } = await cameraAt(page, size);
    expect(x, `centred at ${size.width}px`).toBeCloseTo((size.width - 794 * zoom) / 2);
    expect(x).toBeGreaterThanOrEqual(0);
    const pixels = await page.locator('.scene-canvas').evaluate((c: HTMLCanvasElement) => [c.width / c.clientWidth, c.height / c.clientHeight]);
    expect(pixels).toEqual([2, 2]);
  }
  await page.setViewportSize(WIDE);
  expect(await cameraAt(page, WIDE)).toEqual(before);
});

test('a notebook left on a wide screen opens whole in a slim pane, and opening it saves nothing', async ({ page }) => {
  await create(page, 'Fixed size');
  await page.mouse.move(400, 300);
  await page.mouse.down();
  await page.mouse.move(600, 400, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('.save-status')).toHaveText('Saved locally');
  await page.setViewportSize({ width: 320, height: 834 });
  // Saved wide, not by the change of size.
  await page.evaluate(async () => {
    const path = '/src/db/db.ts';
    const db = await import(path);
    const { notebookId } = (window as any).editor.getState();
    const scene = await db.loadScene(notebookId);
    await db.saveCamera(notebookId, { x: 200, y: 76, zoom: 1, view: { w: 1194, h: 778 } }, scene.rev);
  });
  await page.reload();
  await page.waitForSelector('.scene-canvas');
  await expose(page);
  const { x, zoom } = await cameraAt(page, { width: 320, height: 834 });
  expect(x).toBeCloseTo((320 - 794 * zoom) / 2);
  await page.waitForTimeout(900);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
});

test('changing the size never shows an empty canvas', async ({ page }) => {
  await create(page, 'Infinite');
  await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('.scene-canvas')!;
    (window as any).alphas = [];
    // Runs after the app's own observer, just before the frame is shown.
    new ResizeObserver(() => (window as any).alphas.push(canvas.getContext('2d')!.getImageData(5, 5, 1, 1).data[3])).observe(canvas);
  });
  for (const size of PANES) {
    await page.setViewportSize(size);
    await cameraAt(page, size);
  }
  const alphas = await page.evaluate(() => (window as any).alphas as number[]);
  expect(alphas.length).toBeGreaterThan(PANES.length - 1);
  expect(new Set(alphas)).toEqual(new Set([255]));
});

test('every button stays on screen in the slimmest pane, also when saving fails', async ({ page }) => {
  await create(page, 'Fixed size');
  for (const width of [504, 375, 320]) {
    await page.setViewportSize({ width, height: 834 });
    await cameraAt(page, { width, height: 834 });
    for (const status of ['saved', 'full', 'conflict']) {
      await page.evaluate((s) => (window as any).editor.setState({ status: s }), status);
      const right = await page.locator('.notebook-screen button').evaluateAll((all) => Math.max(...all.map((b) => b.getBoundingClientRect().right)));
      expect(right, `${status} at ${width}px`).toBeLessThanOrEqual(width);
    }
  }
});

test('a notebook stored before sizes were kept opens whole in a slim pane, and widens to its normal size', async ({ page }) => {
  await create(page, 'Fixed size');
  await page.mouse.move(400, 300);
  await page.mouse.down();
  await page.mouse.move(600, 400, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('.save-status')).toHaveText('Saved locally');
  await page.evaluate(async () => {
    const path = '/src/db/db.ts';
    const db = await import(path);
    const { notebookId } = (window as any).editor.getState();
    await db.saveCamera(notebookId, { x: 200, y: 76, zoom: 1 }, (await db.loadScene(notebookId)).rev);
  });
  await page.setViewportSize({ width: 320, height: 834 });
  await page.reload();
  await page.waitForSelector('.scene-canvas');
  await expose(page);
  expect((await cameraAt(page, { width: 320, height: 834 })).x).toBeCloseTo(24);
  await page.setViewportSize(WIDE);
  expect(await cameraAt(page, WIDE)).toEqual({ x: 200, y: 76, zoom: 1 });
});

test('the page still fits when the size changes during a pan', async ({ page }) => {
  await create(page, 'Fixed size');
  await page.getByRole('button', { name: 'Pan', exact: true }).click();
  await page.mouse.move(300, 400);
  await page.mouse.down();
  await page.mouse.move(310, 400);
  const slim = { width: 375, height: 834 };
  await page.setViewportSize(slim);
  const fitted = await cameraAt(page, slim);
  expect(fitted.zoom).toBeLessThan(0.5);
  await page.mouse.move(312, 401);
  await page.mouse.up();
  expect(await cameraAt(page, slim)).toEqual(fitted);
});
