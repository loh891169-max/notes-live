import { expect, test as base, type Page } from '@playwright/test';

// As in data.spec.ts: WebKit only stores pictures with a profile on disk.
const test = base.extend({
  context: async ({ playwright }, use, info) => {
    const context = await playwright.webkit.launchPersistentContext(info.outputPath('profile'), info.project.use);
    await use(context);
    await context.close();
  },
});

async function picture(page: Page, width = 200, height = 100) {
  const data = await page.evaluate(([width, height]) => {
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#4a8';
    ctx.fillRect(0, 0, width, height);
    return canvas.toDataURL('image/png').split(',')[1];
  }, [width, height]);
  return { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') };
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /first notebook|^New notebook/ }).click();
  await page.getByRole('button', { name: 'Create notebook' }).click();
  await page.waitForSelector('.canvas-hint');
});

test('a reference photo floats, moves, resizes and is still there after a reload', async ({ page }) => {
  const toggle = page.getByRole('button', { name: 'Reference picture' });
  const win = page.getByRole('region', { name: 'Reference picture' });
  const img = win.getByRole('img', { name: 'Reference' });
  const area = (await page.locator('.canvas-area').boundingBox())!;
  const drag = async (selector: string, dx: number, dy: number) => {
    const b = (await win.locator(selector).boundingBox())!;
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 6 });
    await page.mouse.up();
  };
  const expectShape = async () => {
    const b = (await img.boundingBox())!;
    expect(Math.abs(b.width / b.height - 2)).toBeLessThan(0.05);
    return b;
  };

  await toggle.click();
  const chooser = page.waitForEvent('filechooser');
  await win.getByRole('button', { name: 'Attach a photo' }).click();
  await (await chooser).setFiles(await picture(page));
  await expect(img).toBeVisible();
  const first = await expectShape();

  await drag('.reference-head', 150, 90);
  const moved = await expectShape();
  expect(moved.x - first.x).toBeCloseTo(150, 0);
  expect(moved.y - first.y).toBeCloseTo(90, 0);

  // To any shape, with the whole picture still in sight.
  const old = (await win.boundingBox())!;
  await drag('.reference-resize', 100, 150);
  const bigger = await expectShape();
  const now = (await win.boundingBox())!;
  expect(now.width - old.width).toBeCloseTo(100, 0);
  expect(now.height - old.height).toBeCloseTo(150, 0);
  expect(bigger.width - moved.width).toBeCloseTo(100, 0);
  expect(bigger.x).toBeCloseTo(moved.x, 0);

  // Never leaves the canvas area or outgrows it.
  await drag('.reference-resize', 3000, 3000);
  await drag('.reference-head', 3000, 3000);
  await expectShape();
  const b = (await win.boundingBox())!;
  expect(b.x).toBeGreaterThanOrEqual(area.x);
  expect(b.y).toBeGreaterThanOrEqual(area.y);
  expect(b.x + b.width).toBeLessThanOrEqual(area.x + area.width);
  expect(b.y + b.height).toBeLessThanOrEqual(area.y + area.height);

  // Closing keeps its place, and the drawing was not touched.
  await win.getByRole('button', { name: 'Close reference' }).click();
  await expect(win).toBeHidden();
  await expect(page.locator('.canvas-hint')).toBeVisible();
  await toggle.click();
  expect(await win.boundingBox()).toEqual(b);

  await page.reload();
  await toggle.click();
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(200);
});

test('the picture moves, zooms and turns behind the window, and resets', async ({ page }) => {
  await page.getByRole('button', { name: 'Reference picture' }).click();
  await page.locator('.reference-window input').setInputFiles(await picture(page));
  const win = page.locator('.reference-window');
  const img = win.locator('img');
  await expect(img).toBeVisible();
  const frame = (await win.boundingBox())!;
  const first = (await img.boundingBox())!;
  const middle = { x: first.x + first.width / 2, y: first.y + first.height / 2 };
  const drag = async (dx: number, dy: number, from = middle) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 5 });
    await page.mouse.up();
  };

  // Zooming about the pointer keeps the middle where it is, and leaves the window alone.
  // Made up: Playwright has no wheel in mobile WebKit.
  await win.locator('.reference-view').evaluate((el, { x, y }) => {
    el.dispatchEvent(new WheelEvent('wheel', { deltaY: -400, ctrlKey: true, clientX: x, clientY: y, cancelable: true }));
  }, middle);
  await expect.poll(async () => (await img.boundingBox())!.width / first.width).toBeCloseTo(Math.exp(0.72), 1);
  const zoomed = (await img.boundingBox())!;
  expect(zoomed.x + zoomed.width / 2).toBeCloseTo(middle.x, 0);

  await drag(-60, 40);
  const moved = (await img.boundingBox())!;
  expect(moved.x - zoomed.x).toBeCloseTo(-60, 0);
  expect(moved.y - zoomed.y).toBeCloseTo(40, 0);
  expect(await win.boundingBox()).toEqual(frame);

  // Making the window bigger shows more of the picture, and does not scale it.
  const grip = (await win.locator('.reference-resize').boundingBox())!;
  await drag(80, 80, { x: grip.x + 16, y: grip.y + 16 });
  expect((await win.boundingBox())!.height - frame.height).toBeCloseTo(80, 0);
  const same = (await img.boundingBox())!;
  expect(same.x).toBeCloseTo(moved.x, 0);
  expect(same.width).toBeCloseTo(moved.width, 0);

  await win.getByRole('button', { name: 'Reset picture' }).click();
  const fitted = (await img.boundingBox())!;
  expect(fitted.width / fitted.height).toBeCloseTo(2, 1);
  expect(fitted.width - first.width).toBeCloseTo(80, 0);

  // Shift+drag a quarter turn about the window's middle.
  const center = { x: fitted.x + fitted.width / 2, y: fitted.y + fitted.height / 2 };
  await page.keyboard.down('Shift');
  await drag(-60, 60, { x: center.x + 60, y: center.y });
  await page.keyboard.up('Shift');
  const turned = (await img.boundingBox())!;
  expect(turned.height / turned.width).toBeCloseTo(2, 1);

  await win.getByRole('button', { name: 'Reset picture' }).click();
  expect(await img.boundingBox()).toEqual(fitted);
});

test('two fingers zoom and turn the picture', async ({ page }) => {
  await page.getByRole('button', { name: 'Reference picture' }).click();
  await page.locator('.reference-window input').setInputFiles(await picture(page));
  const img = page.locator('.reference-window img');
  await expect(img).toBeVisible();
  const first = (await img.boundingBox())!;
  await page.locator('.reference-view').evaluate((el) => {
    // Made-up fingers cannot be captured.
    el.setPointerCapture = () => {};
    const { left, top, width, height } = el.getBoundingClientRect();
    const send = (type: string, pointerId: number, dx: number, dy: number) =>
      el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId, pointerType: 'touch', clientX: left + width / 2 + dx, clientY: top + height / 2 + dy }));
    send('pointerdown', 11, -30, 0);
    send('pointerdown', 12, 30, 0);
    // A quarter turn, twice as far apart.
    send('pointermove', 11, 0, -60);
    send('pointermove', 12, 0, 60);
    send('lostpointercapture', 11, 0, -60);
    send('lostpointercapture', 12, 0, 60);
  });
  await expect.poll(async () => (await img.boundingBox())!.height / first.width).toBeCloseTo(2, 1);
  const turned = (await img.boundingBox())!;
  expect(turned.width / first.height).toBeCloseTo(2, 1);
  expect(turned.x + turned.width / 2).toBeCloseTo(first.x + first.width / 2, 0);
});

test('a tall photo on a low screen leaves the whole header in reach', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.getByRole('button', { name: 'Reference picture' }).click();
  await page.locator('.reference-window input').setInputFiles(await picture(page, 100, 800));
  await expect(page.locator('.reference-window img')).toBeVisible();
  const win = (await page.locator('.reference-window').boundingBox())!;
  const close = (await page.getByRole('button', { name: 'Close reference' }).boundingBox())!;
  expect(close.x + close.width).toBeLessThanOrEqual(win.x + win.width);
  expect(win.y + win.height).toBeLessThanOrEqual(390);
});

test('the reference window still moves after it was closed during a drag', async ({ page }) => {
  const toggle = page.getByRole('button', { name: 'Reference picture' });
  const head = page.locator('.reference-head');
  await toggle.click();
  let b = (await head.boundingBox())!;
  await page.mouse.move(b.x + 40, b.y + 20);
  await page.mouse.down();
  await page.mouse.move(b.x + 60, b.y + 40);
  // As a second finger would.
  await page.getByRole('button', { name: 'Close reference' }).evaluate((el: HTMLElement) => el.click());
  await page.mouse.up();
  await toggle.click();
  b = (await head.boundingBox())!;
  await page.mouse.move(b.x + 40, b.y + 20);
  await page.mouse.down();
  await page.mouse.move(b.x + 140, b.y + 80, { steps: 4 });
  await page.mouse.up();
  expect((await head.boundingBox())!.x - b.x).toBeCloseTo(100, 0);
});

test('a photo that does not fit in storage says so, and does not call the notebook unsaved', async ({ page }) => {
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'assets') throw new DOMException('full', 'QuotaExceededError');
      return put.apply(this, args);
    };
  });
  await page.getByRole('button', { name: 'Reference picture' }).click();
  await page.locator('.reference-window input').setInputFiles(await picture(page));
  await expect(page.getByRole('alert')).toContainText('Could not store "photo.png". Storage is full');
  await expect(page.locator('.save-status')).not.toContainText('Not saved');
});
