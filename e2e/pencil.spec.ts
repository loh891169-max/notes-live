import { expect, test, type Page } from '@playwright/test';

type Step = number | [type: 'down' | 'move' | 'up', pointer: 'pen' | 'touch', id: number, x: number, y: number, pressure?: number];

/** Plays made-up pointer events on the canvas. A number waits that many ms. */
const play = (page: Page, steps: Step[]) =>
  page.evaluate(async (steps) => {
    const canvas = document.querySelector('.scene-canvas')!;
    const box = canvas.getBoundingClientRect();
    for (const step of steps) {
      if (typeof step === 'number') {
        await new Promise((done) => setTimeout(done, step));
        continue;
      }
      const [type, pointerType, pointerId, x, y, pressure = 0.5] = step;
      canvas.dispatchEvent(
        new PointerEvent(`pointer${type}`, {
          pointerType, pointerId, pressure, clientX: box.x + x, clientY: box.y + y, bubbles: true, cancelable: true,
        }),
      );
    }
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  }, steps);

const editor = (page: Page) =>
  page.evaluate(() => {
    const { objects, camera, touchDraw } = (window as any).editor.getState();
    return { objects, camera, touchDraw };
  });

const set = (page: Page, state: object) => page.evaluate((s) => (window as any).editor.setState(s), state);

const stroke = (pointer: 'pen' | 'touch', id: number, x: number, y: number): Step[] => [
  ['down', pointer, id, x, y], ['move', pointer, id, x + 40, y + 20], ['move', pointer, id, x + 80, y], ['up', pointer, id, x + 80, y],
];

/** Longer than a touch is ignored for after the pencil lifts. */
const LATER = 700;

test.beforeEach(async ({ page }) => {
  // Made-up pointers cannot be captured.
  await page.addInitScript(() => (HTMLCanvasElement.prototype.setPointerCapture = () => {}));
  await page.goto('/');
  await page.waitForSelector('.library');
  await page.evaluate(async () => {
    const [db, state] = ['/src/db/db.ts', '/src/state/editor.ts'];
    await (await import(db)).putNotebook({
      id: 'pencil-test', title: 'Pencil', color: '#c96f5c', createdAt: 1, updatedAt: 1, objectCount: 0, layout: 'infinite',
    });
    (window as any).editor = (await import(state)).useEditor;
    location.hash = '#/n/pencil-test';
  });
  await page.waitForSelector('.scene-canvas');
  await set(page, { tool: 'pen', strokeWidth: 8 });
});

test('fingers draw until a pencil is used, then move the page', async ({ page }) => {
  await play(page, [...stroke('touch', 2, 200, 200), LATER]);
  expect((await editor(page)).objects).toHaveLength(1);
  await play(page, [...stroke('pen', 1, 200, 300), LATER]);
  const before = await editor(page);
  await play(page, stroke('touch', 2, 200, 200));
  const after = await editor(page);
  expect(after.objects).toHaveLength(2);
  expect(after.camera.x).toBe(before.camera.x + 80);
});

test('a quick pinch right after the pencil zooms', async ({ page }) => {
  await play(page, [...stroke('pen', 1, 200, 200), 200]);
  const before = await editor(page);
  await play(page, [
    ['down', 'touch', 2, 400, 400], ['down', 'touch', 3, 500, 400], ['move', 'touch', 2, 350, 400], ['move', 'touch', 3, 550, 400],
    ['up', 'touch', 2, 350, 400], ['up', 'touch', 3, 550, 400],
  ]);
  expect((await editor(page)).camera.zoom).toBeGreaterThan(before.camera.zoom * 1.5);
});

for (const touchDraw of [true, false]) {
  test(`a palm landing soon after the pencil lifts does nothing, touch drawing ${touchDraw ? 'on' : 'off'}`, async ({ page }) => {
    await play(page, [...stroke('pen', 1, 200, 200), LATER]);
    await set(page, { touchDraw });
    const before = await editor(page);
    await play(page, [...stroke('pen', 1, 200, 300), 250, ...stroke('touch', 2, 600, 500)]);
    const after = await editor(page);
    expect(after.camera).toEqual(before.camera);
    expect(after.objects).toHaveLength(2);
  });
}

test('a quick touch right after switching tool uses that tool', async ({ page }) => {
  await play(page, stroke('pen', 1, 200, 200));
  await set(page, { tool: 'eraser-object', touchDraw: true });
  await play(page, [200, ...stroke('touch', 2, 200, 200)]);
  expect((await editor(page)).objects).toHaveLength(0);
});

test('a quick touch after picking a tool with the pencil, which then hovers away over the page, uses that tool', async ({ page }) => {
  await play(page, stroke('pen', 1, 200, 200));
  await set(page, { tool: 'eraser-object', touchDraw: true });
  await play(page, [['move', 'pen', 1, 400, 100], ['move', 'pen', 1, 500, 150], 200, ...stroke('touch', 2, 200, 200)]);
  expect((await editor(page)).objects).toHaveLength(0);
});

test('a palm just before, during or just after writing does nothing', async ({ page }) => {
  await play(page, [...stroke('pen', 1, 200, 200), LATER]);
  const before = await editor(page);
  await play(page, [
    ['down', 'touch', 2, 600, 500], ['move', 'touch', 2, 640, 530],
    ['down', 'pen', 1, 200, 300], ['move', 'touch', 2, 660, 560], ['move', 'pen', 1, 280, 320], ['up', 'pen', 1, 280, 320],
    ['up', 'touch', 2, 660, 560], ...stroke('touch', 3, 600, 500),
  ]);
  const after = await editor(page);
  expect(after.camera).toEqual(before.camera);
  expect(after.objects).toHaveLength(2);
});

for (const touchDraw of [true, false]) {
  test(`a palm still resting after a pause does nothing, touch drawing ${touchDraw ? 'on' : 'off'}`, async ({ page }) => {
    await set(page, { touchDraw });
    const before = await editor(page);
    await play(page, [
      ['down', 'pen', 1, 200, 200], ['down', 'touch', 2, 600, 500], ['move', 'pen', 1, 280, 220], ['up', 'pen', 1, 280, 220],
      LATER, ...stroke('touch', 3, 660, 520), ['up', 'touch', 2, 600, 500],
    ]);
    const rested = await editor(page);
    expect(rested.camera).toEqual(before.camera);
    expect(rested.objects).toHaveLength(1);
    // Once the palm has lifted, a finger works again.
    await play(page, stroke('touch', 4, 300, 300));
    const after = await editor(page);
    if (touchDraw) expect(after.objects).toHaveLength(2);
    else expect(after.camera.x).toBe(before.camera.x + 80);
  });
}

test('a palm that lifts just before the pencil lands leaves nothing', async ({ page }) => {
  await play(page, [...stroke('pen', 1, 600, 500), LATER]);
  const before = await editor(page);
  for (const [tool, touchDraw] of [['pen', true], ['eraser-object', true], ['pen', false]] as const) {
    await set(page, { tool, touchDraw });
    await play(page, [...stroke('touch', 2, 600, 500), 100]);
    await set(page, { tool: 'select' });
    await play(page, [['down', 'pen', 1, 100, 100], ['up', 'pen', 1, 100, 100], LATER]);
    const after = await editor(page);
    expect(after.objects).toEqual(before.objects);
    expect(after.camera).toEqual(before.camera);
  }
});

test('quick pencil strokes after a palm are all kept', async ({ page }) => {
  await set(page, { touchDraw: true });
  await play(page, [...stroke('touch', 2, 600, 500), ...stroke('pen', 1, 200, 200), 50, ...stroke('pen', 1, 200, 300)]);
  const { objects } = await editor(page);
  expect(objects).toHaveLength(2);
  expect(objects.every((o: any) => o.points[0].p !== undefined)).toBe(true);
});

test('moves over the page and its bars are kept from Scribble, but sliders still drag', async ({ page }) => {
  const cancelled = (selector: string) =>
    page.locator(selector).first().evaluate((el) => {
      // Desktop WebKit cannot build a Touch; the listener only looks at the target.
      const e = new Event('touchmove', { bubbles: true, cancelable: true });
      el.dispatchEvent(e);
      return e.defaultPrevented;
    });
  expect(await cancelled('.scene-canvas')).toBe(true);
  expect(await cancelled('.toolbar .tool-btn')).toBe(true);
  await set(page, { tool: 'eraser-object' });
  expect(await cancelled('input[type=range]')).toBe(false);
});

test('the pencil erases right after it picks the eraser', async ({ page }) => {
  await play(page, stroke('pen', 1, 200, 200));
  await page.getByRole('button', { name: 'Eraser', exact: true }).evaluate((button) => {
    for (const type of ['pointerdown', 'pointerup'])
      button.dispatchEvent(new PointerEvent(type, { pointerType: 'pen', pointerId: 5, bubbles: true }));
    (button as HTMLElement).click();
  });
  await play(page, [300, ...stroke('pen', 6, 190, 200)]);
  expect((await editor(page)).objects).toHaveLength(0);
});

test('a finger line drawn on purpose stays when the pencil lands soon after', async ({ page }) => {
  await set(page, { touchDraw: true });
  await play(page, [
    ['down', 'touch', 2, 200, 200], ['move', 'touch', 2, 240, 220], LATER, ['move', 'touch', 2, 280, 200], ['up', 'touch', 2, 280, 200],
    100, ...stroke('pen', 1, 200, 300),
  ]);
  expect((await editor(page)).objects).toHaveLength(2);
});

test('a palm cannot erase', async ({ page }) => {
  await play(page, [...stroke('pen', 1, 600, 500), LATER]);
  const before = await editor(page);
  for (const tool of ['eraser-object', 'eraser-pixel']) {
    await set(page, { tool, touchDraw: true });
    await play(page, [
      ['down', 'touch', 2, 600, 500], ['move', 'touch', 2, 640, 520], ['down', 'pen', 1, 100, 100], ['up', 'pen', 1, 100, 100],
      ['up', 'touch', 2, 640, 520], LATER,
    ]);
    expect((await editor(page)).objects).toEqual(before.objects);
  }
});

test('a dot is as thick as the pencil is pressed', async ({ page }) => {
  await play(page, [['down', 'pen', 1, 300, 300, 0], ['move', 'pen', 1, 300, 300, 0.9], ['move', 'pen', 1, 300, 300, 0.2], ['up', 'pen', 1, 300, 300, 0]]);
  const { objects } = await editor(page);
  expect(objects[0].points).toHaveLength(1);
  expect(objects[0].points[0].p).toBeCloseTo(0.9);
  // Browsers can also deliver several samples as one event.
  await page.evaluate(() => {
    PointerEvent.prototype.getCoalescedEvents = function () {
      return [0.4, 0.9, 0.2].map((pressure) => new PointerEvent('pointermove', { pressure, clientX: this.clientX, clientY: this.clientY }));
    };
  });
  await play(page, [['down', 'pen', 1, 400, 300, 0], ['move', 'pen', 1, 400, 300], ['up', 'pen', 1, 400, 300, 0]]);
  expect((await editor(page)).objects[1].points[0].p).toBeCloseTo(0.9);
});

test('the rest of the page stays visible, and follows a zoom, while a stroke is drawn', async ({ page }) => {
  const pixel = (x: number, y: number) =>
    page.evaluate(([x, y]) => {
      const canvas = document.querySelector<HTMLCanvasElement>('.scene-canvas')!;
      const scale = canvas.width / canvas.clientWidth;
      return canvas.getContext('2d')!.getImageData(x * scale, y * scale, 1, 1).data[0];
    }, [x, y]);
  await set(page, { camera: { x: 0, y: 0, zoom: 1 } });
  await play(page, [['down', 'pen', 1, 300, 300], ['up', 'pen', 1, 300, 300]]);
  await play(page, [['down', 'pen', 1, 100, 100], ['move', 'pen', 1, 140, 100], ['move', 'pen', 1, 180, 100]]);
  expect(await pixel(300, 300)).toBeLessThan(80);
  expect(await pixel(140, 100)).toBeLessThan(80);
  await set(page, { camera: { x: 0, y: 0, zoom: 2 } });
  await play(page, []);
  expect(await pixel(600, 600)).toBeLessThan(80);
  expect(await pixel(300, 300)).toBeGreaterThan(200);
});
