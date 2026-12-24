import { expect, test, type Locator, type Page } from '@playwright/test';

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
    const { objects, camera, touchDraw, tool } = (window as any).editor.getState();
    return { objects, camera, touchDraw, tool };
  });

const set = (page: Page, state: object) => page.evaluate((s) => (window as any).editor.setState(s), state);

/** Sends a made-up touch event to the middle of `target`, and says whether the page cancelled it. */
const touch = (target: Locator, type: string, touchType: 'stylus' | 'direct', fingers = 1) =>
  target.evaluate(
    (el, [type, touchType, fingers]) => {
      const box = el.getBoundingClientRect();
      const e = new Event(type, { bubbles: true, cancelable: true });
      const changedTouches = [{ touchType, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 }];
      Object.defineProperty(e, 'changedTouches', { value: changedTouches });
      Object.defineProperty(e, 'targetTouches', { value: { length: fingers } });
      el.dispatchEvent(e);
      return e.defaultPrevented;
    },
    [type, touchType, fingers] as const,
  );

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

test('the pencil keeps its touches from iPadOS and still presses buttons', async ({ page }) => {
  const canvas = page.locator('.scene-canvas');
  expect(await touch(canvas, 'touchstart', 'stylus')).toBe(true);
  expect(await touch(canvas, 'touchmove', 'stylus')).toBe(true);
  expect(await touch(canvas, 'touchstart', 'direct')).toBe(false);
  expect(await touch(page.getByLabel('Smoothing'), 'touchstart', 'stylus')).toBe(false);
  // Cancelling the touch stops Safari's click, so the tap has to press the button itself.
  const zoomIn = page.getByRole('button', { name: 'Zoom in', exact: true });
  const before = (await editor(page)).camera.zoom;
  expect(await touch(zoomIn, 'touchstart', 'stylus')).toBe(true);
  expect(await touch(zoomIn, 'touchend', 'stylus')).toBe(true);
  expect((await editor(page)).camera.zoom).toBeGreaterThan(before);
});

test('a finger picks a tool while the pencil is down', async ({ page }) => {
  await play(page, [['down', 'pen', 1, 200, 200], ['move', 'pen', 1, 240, 220]]);
  // iPadOS sends no click while another touch is down, so only pointerdown reaches the button.
  await page.getByRole('button', { name: 'Eraser', exact: true }).dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 2 });
  expect((await editor(page)).tool).toBe('eraser-object');
  await play(page, [['up', 'pen', 1, 240, 220], ['down', 'pen', 1, 200, 300]]);
  for (const name of ['Pen', 'Red ink', 'Stroke width 2.5']) {
    await page.getByRole('button', { name, exact: true }).dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 2 });
  }
  const { tool, inkColor, strokeWidth } = await page.evaluate(() => (window as any).editor.getState());
  expect([tool, inkColor, strokeWidth]).toEqual(['pen', '#d64545', 2.5]);
  await play(page, [['up', 'pen', 1, 200, 300]]);
  expect((await editor(page)).objects).toHaveLength(1);
});

test('picking another tool while dragging a selection box leaves nothing selected', async ({ page }) => {
  await play(page, stroke('pen', 1, 200, 200));
  await set(page, { tool: 'select' });
  const selected = () => page.evaluate(() => (window as any).editor.getState().selectedIds.length);
  await play(page, [['down', 'pen', 1, 150, 150], ['move', 'pen', 1, 300, 250]]);
  expect(await selected()).toBe(1);
  await page.getByRole('button', { name: 'Pen', exact: true }).dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 2 });
  await play(page, [['move', 'pen', 1, 320, 270], ['up', 'pen', 1, 320, 270]]);
  expect(await selected()).toBe(0);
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

test('curved ink, and a hairpin, have no gaps when zoomed in', async ({ page }) => {
  await set(page, { camera: { x: 0, y: 0, zoom: 1 }, strokeWidth: 2.5 });
  const path: number[][] = [];
  for (let i = 0; i <= 90; i++) path.push([200 + 50 * Math.cos(Math.PI * (1 + i / 90)), 150 + 50 * Math.sin(Math.PI * (1 + i / 90)), 0.2 + i / 120]);
  for (let i = 1; i <= 20; i++) path.push([250 + i / 4, 150 + i * 4, 0.95]);
  for (let i = 1; i <= 20; i++) path.push([255 + i / 4, 230 - i * 4, 0.95]);
  const [ex, ey] = path[path.length - 1];
  await play(page, [...path.map(([x, y, p], i) => [i ? 'move' : 'down', 'pen', 1, x, y, p] as Step), ['up', 'pen', 1, ex, ey]]);
  const camera = { x: 100 - 150 * 6, y: 30 - 100 * 6, zoom: 6 };
  await set(page, { camera });
  await play(page, []);
  // The ink's middle line, at points along every piece of it, in screen pixels.
  const pts = (await editor(page)).objects[0].points as Array<{ x: number; y: number }>;
  const mid = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const probes: number[][] = [];
  for (let i = 1; i < pts.length - 1; i++) {
    const [s, c, e] = [i === 1 ? pts[0] : mid(pts[i - 1], pts[i]), pts[i], mid(pts[i], pts[i + 1])];
    for (const t of [0.1, 0.25, 0.5, 0.75, 0.9]) {
      const x = (1 - t) ** 2 * s.x + 2 * (1 - t) * t * c.x + t * t * e.x;
      const y = (1 - t) ** 2 * s.y + 2 * (1 - t) * t * c.y + t * t * e.y;
      probes.push([x * camera.zoom + camera.x, y * camera.zoom + camera.y]);
    }
  }
  const reds = await page.evaluate((probes) => {
    const canvas = document.querySelector<HTMLCanvasElement>('.scene-canvas')!;
    const scale = canvas.width / canvas.clientWidth;
    const ctx = canvas.getContext('2d')!;
    return probes.map(([x, y]) => ctx.getImageData(x * scale, y * scale, 1, 1).data[0]);
  }, probes);
  expect(probes.length).toBeGreaterThan(20);
  expect(reds.filter((red) => red > 80)).toEqual([]);
});

test('smoothing cuts the corner but the stroke still ends at the pencil', async ({ page }) => {
  const corner = [['down', 'pen', 1, 200, 200], ['move', 'pen', 1, 300, 200], ['move', 'pen', 1, 300, 300], ['up', 'pen', 1, 300, 300]] as Step[];
  await play(page, corner);
  await set(page, { smoothing: 0.9 });
  await play(page, corner.map((s) => (typeof s === 'number' ? s : [s[0], s[1], 2, s[3], s[4] + 150])) as Step[]);
  const [sharp, smooth] = (await editor(page)).objects;
  const xs = (o: any) => o.points.map((p: any) => p.x);
  expect(Math.max(...xs(sharp))).toBeGreaterThan(Math.max(...xs(smooth).slice(0, -1)));
  expect(smooth.points.at(-1).x).toBeCloseTo(sharp.points.at(-1).x);
  expect(smooth.points.at(-1).y - sharp.points.at(-1).y).toBeCloseTo(150 / (await editor(page)).camera.zoom);
});

test('holding the pencil still after a stroke snaps it to a line or a circle, and only then', async ({ page }) => {
  await set(page, { smoothing: 0 });
  const wavy = (x: number): Step => ['move', 'pen', 1, x, 200 + (x % 20 === 0 ? 2 : -2)];
  const xs = Array.from({ length: 30 }, (_, i) => 100 + i * 10);
  await play(page, [['down', 'pen', 1, 100, 200], ...xs.map(wavy), ['up', 'pen', 1, 390, 200], LATER]);
  await play(page, [['down', 'pen', 1, 100, 200], ...xs.map(wavy), 700, ['up', 'pen', 1, 390, 200], LATER]);
  const ring: Step[] = Array.from({ length: 60 }, (_, i) => {
    const a = (i / 59) * Math.PI * 2;
    return ['move', 'pen', 1, 300 + Math.cos(a) * (80 + (i % 3)), 400 + Math.sin(a) * 76];
  });
  await play(page, [['down', 'pen', 1, 381, 400], ...ring, 700, ['up', 'pen', 1, 380, 400], LATER]);

  const [kept, line, circle] = (await editor(page)).objects;
  expect(kept.points.length).toBeGreaterThan(2);
  expect(line.points).toHaveLength(2);
  const { x, y, w, h } = circle.bbox;
  const r = circle.points.map((q: { x: number; y: number }) => Math.hypot(q.x - x - w / 2, q.y - y - h / 2));
  expect(Math.max(...r) - Math.min(...r)).toBeLessThan(2);
});

test('a held square keeps sharp corners, and drawing on after a pause keeps all the ink', async ({ page }) => {
  await set(page, { smoothing: 0, strokeWidth: 2.5, camera: { x: 0, y: 0, zoom: 1 } });
  // Twenty moves along each side, with a little wobble.
  const along = (pts: number[][]): Step[] =>
    pts.slice(1).flatMap(([bx, by], i) => {
      const [ax, ay] = pts[i];
      return Array.from({ length: 20 }, (_, k): Step => ['move', 'pen', 1, ax + ((bx - ax) * (k + 1)) / 20 + (k % 2), ay + ((by - ay) * (k + 1)) / 20]);
    });
  const square = [[100, 100], [300, 102], [302, 300], [101, 298], [100, 104]];
  await play(page, [['down', 'pen', 1, 100, 100], ...along(square), 700, ['up', 'pen', 1, 100, 104], LATER]);
  const corners = (await editor(page)).objects[0].points as Array<{ x: number; y: number }>;
  const reds = await page.evaluate((corners) => {
    const canvas = document.querySelector<HTMLCanvasElement>('.scene-canvas')!;
    const scale = canvas.width / canvas.clientWidth;
    return corners.map(({ x, y }) => canvas.getContext('2d')!.getImageData(x * scale, y * scale, 1, 1).data[0]);
  }, corners);
  expect(reds.filter((red) => red > 80)).toEqual([]);
  // A pause snaps this square too, then drawing on brings back the ink with a tail.
  const tailed = [...square.map(([x, y]) => [x + 350, y]), [450, 400]];
  await play(page, [['down', 'pen', 1, 450, 100], ...along(tailed.slice(0, 5)), 700, ...along(tailed.slice(4)), ['up', 'pen', 1, 450, 400], LATER]);
  const { bbox, points } = (await editor(page)).objects[1];
  expect(bbox.h).toBeGreaterThan(290);
  expect(points.length).toBeGreaterThan(10);
});

test('after a held stroke snaps to a line, its end follows the pencil until it lifts', async ({ page }) => {
  await set(page, { smoothing: 0, strokeWidth: 2.5, camera: { x: 0, y: 0, zoom: 1 } });
  const wavy = Array.from({ length: 30 }, (_, i): Step => ['move', 'pen', 1, 210 + i * 10, 300 + (i % 2) * 3]);
  await play(page, [['down', 'pen', 1, 200, 300], ...wavy, 700, ['move', 'pen', 1, 505, 304], ['move', 'pen', 1, 450, 400]]);
  const red = (x: number, y: number) =>
    page.evaluate(([x, y]) => {
      const canvas = document.querySelector<HTMLCanvasElement>('.scene-canvas')!;
      const scale = canvas.width / canvas.clientWidth;
      return canvas.getContext('2d')!.getImageData(x * scale, y * scale, 1, 1).data[0];
    }, [x, y]);
  // Drawn where it is now, and no longer where it was.
  expect(await red(325, 350)).toBeLessThan(80);
  expect(await red(400, 301)).toBeGreaterThan(200);
  // Resting again changes nothing, and it can swing right round.
  await play(page, [700, ['move', 'pen', 1, 120, 180], ['up', 'pen', 1, 120, 180]]);
  const { objects } = await editor(page);
  expect(objects).toHaveLength(1);
  expect(objects[0].points.map(({ x, y }: any) => [Math.round(x), Math.round(y)])).toEqual([[200, 300], [120, 180]]);
  await page.evaluate(() => (window as any).editor.getState().undo());
  expect((await editor(page)).objects).toHaveLength(0);
});

test('a held L-shaped outline snaps to six sharp corners', async ({ page }) => {
  await set(page, { smoothing: 0, strokeWidth: 2.5, camera: { x: 0, y: 0, zoom: 1 } });
  const outline = [[300, 150], [360, 152], [358, 300], [500, 303], [502, 380], [301, 378], [300, 156]];
  const steps = outline.slice(1).flatMap(([bx, by], i) => {
    const [ax, ay] = outline[i];
    return Array.from({ length: 20 }, (_, k): Step => ['move', 'pen', 1, ax + ((bx - ax) * (k + 1)) / 20 + (k % 2), ay + ((by - ay) * (k + 1)) / 20]);
  });
  await play(page, [['down', 'pen', 1, 300, 150], ...steps, 700, ['up', 'pen', 1, 300, 156], LATER]);
  const { points } = (await editor(page)).objects[0];
  // Every corner is stored twice, to stay sharp.
  expect(points).toHaveLength(12);
  expect(new Set(points.map((q: { x: number }) => q.x)).size).toBe(3);
  expect(new Set(points.map((q: { y: number }) => q.y)).size).toBe(3);
});

test('a finger whose lift was missed does not turn the next one into a pinch', async ({ page }) => {
  await set(page, { tool: 'pen', touchDraw: false });
  const send = (type: string, id: number, x: number, y: number, isPrimary: boolean) =>
    page.evaluate(
      ([type, pointerId, x, y, isPrimary]) => {
        const canvas = document.querySelector('.scene-canvas')!;
        const box = canvas.getBoundingClientRect();
        const init = { pointerType: 'touch', pointerId, isPrimary, clientX: box.x + x, clientY: box.y + y, bubbles: true, cancelable: true };
        canvas.dispatchEvent(new PointerEvent(`pointer${type}`, init));
      },
      [type, id, x, y, isPrimary] as const,
    );
  // Two fingers land and only one lift arrives.
  await send('down', 1, 300, 300, true);
  await send('down', 2, 400, 300, false);
  await send('up', 2, 400, 300, false);

  const before = (await editor(page)).camera;
  await send('down', 3, 600, 400, true);
  await send('move', 3, 700, 450, true);
  expect((await editor(page)).camera).toEqual({ x: before.x + 100, y: before.y + 50, zoom: before.zoom });

  // That lift is missed too. A pinch to twice the distance still zooms to twice the size.
  await send('down', 4, 500, 400, true);
  await send('down', 5, 600, 400, false);
  await send('move', 5, 700, 400, false);
  expect((await editor(page)).camera.zoom).toBeCloseTo(before.zoom * 2);
});

test('pencil samples that arrive late or twice do not make the line double back', async ({ page }) => {
  await set(page, { smoothing: 0, strokeWidth: 2.5, camera: { x: 0, y: 0, zoom: 6.32 } });
  await page.evaluate(async () => {
    const canvas = document.querySelector('.scene-canvas')!;
    const box = canvas.getBoundingClientRect();
    const event = (type: string, i: number) =>
      new PointerEvent(`pointer${type}`, {
        pointerType: 'pen', pointerId: 1, pressure: 0.3, bubbles: true, cancelable: true,
        clientX: box.x + 100 + i * 12, clientY: box.y + 500 - i * 8 + (i * i) / 12,
      });
    canvas.dispatchEvent(event('down', 0));
    let before: PointerEvent[] = [];
    for (let i = 1; i <= 40; i += 4) {
      const batch: PointerEvent[] = [];
      for (let k = i; k < i + 4; k++) {
        await new Promise((done) => setTimeout(done, 4));
        batch.push(event('move', k));
      }
      const move = event('move', i + 3);
      // Each batch starts with the one before it again.
      const all = [...before, ...batch];
      move.getCoalescedEvents = () => all;
      canvas.dispatchEvent(move);
      before = batch;
    }
    canvas.dispatchEvent(event('up', 40));
  });
  const xs = (await editor(page)).objects[0].points.map((p: { x: number }) => p.x);
  expect(xs.length).toBeGreaterThan(3);
  expect(xs).toEqual([...xs].sort((a, b) => a - b));
});

test('a pencil that bounces draws both strokes, even when the first lift arrives late or never', async ({ page }) => {
  await play(page, [
    ['down', 'pen', 1, 200, 200], ['move', 'pen', 1, 240, 220],
    ['down', 'pen', 2, 250, 220], ['up', 'pen', 1, 240, 220], ['move', 'pen', 2, 300, 240],
    // The second lift never arrives.
    ...stroke('pen', 3, 200, 400),
  ]);
  const { objects } = await editor(page);
  expect(objects).toHaveLength(3);
  expect(objects.every((o: any) => o.points.length > 1)).toBe(true);
});

test('a selection moves when dragged from anywhere inside its box, and a tap there picks what is under it', async ({ page }) => {
  await set(page, { camera: { x: 0, y: 0, zoom: 1 }, strokeWidth: 2.5 });
  // A wide V, and a short line inside it that touches neither side.
  await play(page, [
    ['down', 'pen', 1, 200, 200], ['move', 'pen', 1, 300, 400], ['move', 'pen', 1, 400, 200], ['up', 'pen', 1, 400, 200],
    ['down', 'pen', 1, 280, 220], ['move', 'pen', 1, 320, 220], ['up', 'pen', 1, 320, 220],
  ]);
  const [v, line] = (await editor(page)).objects;
  await set(page, { tool: 'select', selectedIds: [v.id] });
  const selected = () => page.evaluate(() => (window as any).editor.getState().selectedIds);
  const drag = async (x: number, y: number, dx: number, dy: number) => {
    await play(page, [['down', 'pen', 1, x, y], ['move', 'pen', 1, x + dx, y + dy], ['up', 'pen', 1, x + dx, y + dy]]);
    const { objects } = await editor(page);
    expect(objects[1]).toEqual(line);
    expect(await selected()).toEqual([v.id]);
    return [objects[0].bbox.x - v.bbox.x, objects[0].bbox.y - v.bbox.y].map(Math.round);
  };

  // From on top of the line, which is not selected, then back from empty space.
  expect(await drag(300, 220, 50, -30)).toEqual([50, -30]);
  expect(await drag(300, 260, -50, 30)).toEqual([0, 0]);
  const after = (await editor(page)).objects;

  await play(page, [['down', 'pen', 1, 318, 220], ['up', 'pen', 1, 318, 220]]);
  expect(await selected()).toEqual([line.id]);
  await set(page, { selectedIds: [v.id] });
  await play(page, [['down', 'pen', 1, 300, 280], ['up', 'pen', 1, 300, 280]]);
  expect(await selected()).toEqual([]);
  expect((await editor(page)).objects).toEqual(after);
});

test('a corner resizes the selected ink and text together, keeping proportions, and undo brings it back', async ({ page }) => {
  await set(page, { camera: { x: 0, y: 0, zoom: 1 }, strokeWidth: 4 });
  await play(page, [
    ['down', 'pen', 1, 200, 200], ['move', 'pen', 1, 250, 280], ['move', 'pen', 1, 300, 200], ['up', 'pen', 1, 300, 200],
    ['down', 'pen', 1, 200, 300], ['move', 'pen', 1, 300, 300], ['up', 'pen', 1, 300, 300],
  ]);
  const text = { id: 'words', type: 'text', x: 220, y: 320, w: 60, h: 30, text: 'Hi', fontSize: 24, color: '#1f1f1d', fontFamily: 'sans-serif', bbox: { x: 220, y: 320, w: 60, h: 30 } };
  const before = [...(await editor(page)).objects, text];
  await set(page, { objects: before, tool: 'select', selectedIds: before.map((o: any) => o.id) });
  const box = (objects: any[]) => {
    const all = objects.map((o) => o.bbox);
    const [x, y] = [Math.min(...all.map((b) => b.x)), Math.min(...all.map((b) => b.y))];
    return { x, y, w: Math.max(...all.map((b) => b.x + b.w)) - x, h: Math.max(...all.map((b) => b.y + b.h)) - y };
  };
  const b = box(before);
  // A little off the corner: the box must not jump to the pencil.
  const [x, y] = [b.x + b.w + 4, b.y + b.h + 4];
  await play(page, [['down', 'pen', 1, x, y], ['move', 'pen', 1, x + b.w / 2, y + b.h / 2], ['move', 'pen', 1, x + b.w, y + b.h], ['up', 'pen', 1, x + b.w, y + b.h]]);
  const bigger = (await editor(page)).objects;
  expect(bigger[0].width).toBeCloseTo(8);
  expect(bigger[2].fontSize).toBeCloseTo(48);
  expect(bigger[1].points[1].x - bigger[1].points[0].x).toBeCloseTo(200);
  // Within the pixel of air a stroke's box keeps around it, which does not grow.
  for (const side of ['x', 'y'] as const) expect(Math.abs(box(bigger)[side] - b[side])).toBeLessThan(2);
  for (const side of ['w', 'h'] as const) expect(Math.abs(box(bigger)[side] - 2 * b[side])).toBeLessThan(3);

  // Past the opposite corner it stops small instead of turning over.
  const c = box(bigger);
  await play(page, [['down', 'pen', 1, c.x + c.w, c.y + c.h], ['move', 'pen', 1, 20, 20], ['up', 'pen', 1, 20, 20]]);
  const tiny = box((await editor(page)).objects);
  expect(Math.max(tiny.w, tiny.h)).toBeGreaterThan(10);
  await page.evaluate(() => { (window as any).editor.getState().undo(); (window as any).editor.getState().undo(); });
  expect((await editor(page)).objects).toEqual(before);
});

test('on a page, a resized selection stays on it', async ({ page }) => {
  await set(page, { layout: 'a4', pageCount: 1, camera: { x: 0, y: 0, zoom: 1 }, strokeWidth: 4 });
  await play(page, stroke('pen', 1, 400, 300));
  const { objects } = await editor(page);
  await set(page, { tool: 'select', selectedIds: [objects[0].id] });
  const { x, y, w, h } = objects[0].bbox;
  await play(page, [['down', 'pen', 1, x + w, y + h], ['move', 'pen', 1, x + 1500, y + 700], ['up', 'pen', 1, x + 1500, y + 700]]);
  const after = (await editor(page)).objects[0].bbox;
  expect(after.w).toBeGreaterThan(w * 1.5);
  expect(after.x + after.w).toBeLessThan(794 + 3);
});

test('a finger moves and resizes the selection after a pencil was used, and pans anywhere else', async ({ page }) => {
  await set(page, { camera: { x: 0, y: 0, zoom: 1 }, strokeWidth: 4 });
  await play(page, [...stroke('pen', 1, 300, 300), LATER]);
  const before = await editor(page);
  const { id, bbox: b } = before.objects[0];
  await set(page, { tool: 'select', selectedIds: [id] });
  await play(page, [['down', 'touch', 2, 340, 312], ['move', 'touch', 2, 390, 342], ['up', 'touch', 2, 390, 342]]);
  const moved = await editor(page);
  expect(moved.camera).toEqual(before.camera);
  expect(moved.objects[0].bbox.x - b.x).toBeCloseTo(50);
  const [x, y] = [b.x + 50 + b.w, b.y + 30 + b.h];
  await play(page, [['down', 'touch', 2, x, y], ['move', 'touch', 2, x + b.w, y + b.h], ['up', 'touch', 2, x + b.w, y + b.h]]);
  expect((await editor(page)).objects[0].width).toBeCloseTo(8);
  await play(page, [['down', 'touch', 2, 700, 600], ['move', 'touch', 2, 740, 620], ['up', 'touch', 2, 740, 620]]);
  expect((await editor(page)).camera.x).toBe(before.camera.x + 40);

  // A palm that nudged it is undone when the pencil lands.
  const kept = (await editor(page)).objects;
  await play(page, [['down', 'touch', 2, 460, 370], ['move', 'touch', 2, 480, 390], ['down', 'pen', 1, 100, 600], ['up', 'pen', 1, 100, 600], ['up', 'touch', 2, 480, 390]]);
  expect((await editor(page)).objects).toEqual(kept);
});

test('the hint on an empty page stays in the middle of the screen at one size', async ({ page }) => {
  const hint = page.locator('.canvas-hint');
  for (const layout of ['a4', 'infinite']) {
    await set(page, { layout, pageCount: 1, camera: { x: 100, y: 76, zoom: 1 } });
    const before = (await hint.boundingBox())!;
    const area = (await page.locator('.canvas-wrap').boundingBox())!;
    expect(before.x + before.width / 2).toBeCloseTo(area.x + area.width / 2, 0);
    expect(before.y + before.height / 2).toBeCloseTo(area.y + area.height / 2, 0);
    for (const camera of [{ x: -300, y: -500, zoom: 3 }, { x: 400, y: 200, zoom: 0.4 }]) {
      await set(page, { camera });
      expect(await hint.boundingBox()).toEqual(before);
    }
  }
});

const tapAt = (x: number, y: number): Step[] => [['down', 'pen', 1, x, y], 30, ['move', 'pen', 1, x + 1, y], ['up', 'pen', 1, x + 1, y]];

test('two quick pencil taps switch between pen and eraser and leave the page as it was', async ({ page }) => {
  await play(page, [...stroke('pen', 1, 200, 200), LATER]);
  const history = () => page.evaluate(() => (window as any).editor.getState().past.length);
  const before = await editor(page);
  const steps = await history();
  // On the stroke, so the eraser's taps hit it.
  const twice = [...tapAt(200, 200), 100, ...tapAt(203, 202)];
  // The eraser mode in use comes back.
  for (const eraser of ['eraser-object', 'eraser-pixel']) {
    await set(page, { tool: eraser });
    for (const tool of ['pen', eraser]) {
      await play(page, [...twice, LATER]);
      const after = await editor(page);
      expect(after.tool).toBe(tool);
      expect(after.objects).toEqual(before.objects);
      expect(await history()).toBe(steps);
    }
  }
});

test('a palm right after a double tap does nothing', async ({ page }) => {
  await play(page, [...stroke('pen', 1, 600, 500), LATER]);
  await set(page, { touchDraw: true });
  const before = await editor(page);
  await play(page, [...tapAt(200, 200), 100, ...tapAt(200, 200), 200, ...stroke('touch', 2, 600, 500)]);
  const after = await editor(page);
  expect(after.tool).toBe('eraser-object');
  expect(after.objects).toEqual(before.objects);
});

test('dots, bounces, strokes and other tools are not a double tap', async ({ page }) => {
  const cases: Array<[steps: Step[], marks: number]> = [
    // A colon.
    [[...tapAt(200, 200), 100, ...tapAt(200, 214)], 2],
    // Too slow.
    [[...tapAt(300, 200), 500, ...tapAt(300, 200)], 2],
    // A bounce.
    [[['down', 'pen', 1, 400, 200], ['up', 'pen', 1, 400, 200], ['down', 'pen', 1, 400, 200], ['up', 'pen', 1, 400, 200]], 2],
    // A dot, then a stroke from the same place.
    [[...tapAt(500, 200), 100, ...stroke('pen', 1, 500, 200)], 2],
  ];
  let total = 0;
  for (const [steps, marks] of cases) {
    await play(page, [...steps, LATER]);
    const { tool, objects } = await editor(page);
    expect(tool).toBe('pen');
    expect(objects).toHaveLength((total += marks));
  }
  await set(page, { tool: 'select' });
  await play(page, [...tapAt(200, 400), 100, ...tapAt(200, 400)]);
  expect((await editor(page)).tool).toBe('select');
});

/** A tap with several fingers, which land and lift one after the other. */
const fingerTap = (count: number, dx = 0): Step[] => {
  const each = (type: 'down' | 'move' | 'up', dx = 0) =>
    Array.from({ length: count }, (_, i): Step => [type, 'touch', 10 + i, 300 + i * 70 + dx, 400]);
  return [...each('down'), 40, ...each('move', 2 + dx), ...each('up', 2 + dx)];
};

test('a tap with two fingers undoes and with three redoes, whatever the tool', async ({ page }) => {
  // Across where the first finger lands, so an eraser's first finger hits it.
  await play(page, [...stroke('pen', 1, 280, 400), ...stroke('pen', 1, 280, 400), LATER]);
  const before = await editor(page);
  for (const touchDraw of [true, false]) {
    for (const tool of ['pen', 'eraser-object', 'eraser-pixel', 'select', 'shape', 'text', 'hand']) {
      await set(page, { tool, touchDraw });
      await play(page, fingerTap(2));
      expect((await editor(page)).objects, `${tool} undo`).toEqual(before.objects.slice(0, 1));
      await play(page, fingerTap(2));
      expect((await editor(page)).objects, `${tool} undo twice`).toEqual([]);
      await play(page, [...fingerTap(3), ...fingerTap(3)]);
      const after = await editor(page);
      expect(after.objects, `${tool} redo`).toEqual(before.objects);
      expect(after.camera).toEqual(before.camera);
      await expect(page.locator('.canvas-wrap textarea')).toHaveCount(0);
    }
  }
});

test('a tap while typing counts every finger: three keep the text, two undo it', async ({ page }) => {
  for (const [fingers, left] of [[3, 1], [2, 0]] as const) {
    await set(page, { tool: 'text', touchDraw: true, objects: [], past: [], future: [] });
    await play(page, [['down', 'touch', 2, 300, 200], ['up', 'touch', 2, 300, 200]]);
    const box = page.locator('.canvas-wrap textarea');
    await expect(box).toBeFocused();
    await box.fill('hello');
    await play(page, fingerTap(fingers));
    expect((await editor(page)).objects).toHaveLength(left);
    await expect(box).toHaveCount(0);
  }
});

test('a pencil landing right after a redo keeps it', async ({ page }) => {
  await play(page, [...stroke('pen', 1, 200, 200), LATER, ...fingerTap(2), ...fingerTap(3), 50, ...stroke('pen', 1, 200, 300)]);
  expect((await editor(page)).objects).toHaveLength(2);
});

test('a pinch, a long press, one finger and a palm do not undo', async ({ page }) => {
  await play(page, stroke('pen', 1, 200, 200));
  // Two parts of the palm, soon after the pencil.
  await play(page, [200, ...fingerTap(2), LATER]);
  expect((await editor(page)).objects).toHaveLength(1);
  await play(page, [...fingerTap(2, 30), ...fingerTap(1)]);
  await play(page, [['down', 'touch', 2, 300, 400], ['down', 'touch', 3, 400, 400], 500, ['up', 'touch', 2, 300, 400], ['up', 'touch', 3, 400, 400]]);
  expect((await editor(page)).objects).toHaveLength(1);
});

test('a tap with several fingers is kept from iPadOS, which would show its undo bar', async ({ page }) => {
  const canvas = page.locator('.scene-canvas');
  expect(await touch(canvas, 'touchstart', 'direct', 3)).toBe(true);
  // The last finger to lift leaves none.
  expect(await touch(canvas, 'touchend', 'direct', 0)).toBe(true);
  expect(await touch(canvas, 'touchstart', 'direct', 1)).toBe(false);
  expect(await touch(canvas, 'touchend', 'direct', 0)).toBe(false);
});
