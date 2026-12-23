import { expect, test } from '@playwright/test';

// The canvas keeps its picture between frames and only draws what is new. It must never differ from a fresh drawing.
for (const [layout, pattern, color] of [['infinite', 'dots'], ['infinite', 'grid'], ['a5', 'dots', '#1c2740']]) {
  test(`${layout}, ${pattern}: the kept picture matches a fresh one through pans, zooms and edits`, async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.library');
    await page.evaluate(
      async ([layout, paper]) => {
        const db = await import('/src/db/db.ts' as string);
        const { makeShape, boundsOfPoints } = await import('/src/canvas/geometry.ts' as string);
        const colors = ['#1f1f1d', '#d64545', '#2f6fbf'];
        // The same page every time.
        let seed = 7;
        const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        const make = (i: number) => {
          const [x, y, color] = [random() * 1500 - 100, random() * 2000 - 100, colors[i % 3]];
          if (i % 12 === 0) return makeShape(`o${i}`, ['rect', 'ellipse', 'arrow'][(i / 12) % 3], x, y, 120, 5, color, 'none', 8);
          if (i % 12 === 1) {
            const box = { x, y, w: 120, h: 52 };
            return { id: `o${i}`, type: 'text', ...box, text: 'Ågjpq', fontSize: 40, color, fontFamily: "'Instrument Sans Variable', system-ui, sans-serif", bbox: box };
          }
          const width = [1.5, 4.5, 20][i % 3];
          const points = Array.from({ length: 30 }, (_, j) => ({ x: x + j * 3, y: y + 25 * Math.sin(j / 4 + i), p: 0.2 + 0.8 * random() }));
          return { id: `o${i}`, type: 'stroke', points, color, width, bbox: boundsOfPoints(points, width / 2 + 1) };
        };
        const objects = Array.from({ length: 700 }, (_, i) => make(i));
        const scene = { notebookId: 'layer-test', objects, camera: { x: 100, y: 50, zoom: 1 }, updatedAt: 1, pageCount: 3 };
        const record = { id: 'layer-test', title: 'L', color: '#c96f5c', createdAt: 1, updatedAt: 1, objectCount: 700, layout, paper };
        await db.replaceNotebook(record, scene, []);
        Object.assign(window, { make, random, editor: (await import('/src/state/editor.ts' as string)).useEditor });
        location.hash = '#/n/layer-test';
      },
      [layout, { pattern, color }] as const,
    );
    await page.waitForSelector('.scene-canvas');

    const worst = await page.evaluate(async () => {
      const { editor, make, random } = window as any;
      const canvas = document.querySelector<HTMLCanvasElement>('.scene-canvas')!;
      const frames = async (n: number) => {
        for (let i = 0; i < n; i++) await new Promise((done) => requestAnimationFrame(done));
      };
      const pixels = () => new Uint32Array(canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data.buffer.slice(0));
      const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
      const camera = (change: (c: any) => object) => {
        const st = editor.getState();
        st.setCamera({ ...st.camera, ...change(st.camera) });
      };
      let added = 1000;
      const steps: Record<string, () => void> = {
        pan: () => camera((c) => ({ x: c.x + random() * 80 - 40, y: c.y + random() * 300 - 200 })),
        jump: () => camera((c) => ({ y: c.y - 700 })),
        zoom: () => camera((c) => ({ zoom: Math.min(3, Math.max(0.2, c.zoom * (0.8 + random() * 0.45))) })),
        add: () => editor.getState().addObject(make(added++)),
        erase: () => {
          const st = editor.getState();
          const every = 2 + Math.floor(random() * 90);
          st.commitObjects(st.objects.filter((_: object, i: number) => i % every !== 0));
        },
        undo: () => editor.getState().undo(),
      };
      const names = Object.keys(steps);
      let worst = { different: 0, after: '' };
      for (let round = 0; round < 8; round++) {
        const done: string[] = [];
        for (let i = 0; i < 6; i++) {
          const name = names[Math.floor(random() * names.length)];
          steps[name]();
          done.push(name);
          await frames(random() < 0.5 ? 1 : 2);
        }
        // Time for a stretched picture to be drawn sharp.
        await wait(250);
        await frames(20);
        const kept = pixels();
        document.dispatchEvent(new Event('visibilitychange'));
        await frames(3);
        const fresh = pixels();
        let different = 0;
        for (let i = 0; i < kept.length; i++) {
          if (kept[i] === fresh[i]) continue;
          const by = (shift: number) => Math.abs(((kept[i] >> shift) & 255) - ((fresh[i] >> shift) & 255));
          if (by(0) + by(8) + by(16) > 60) different++;
        }
        if (different > worst.different) worst = { different, after: done.join(', ') };
      }
      return worst;
    });
    // WebKit softens the edge of ink a little differently where it is cut off: a few pixels. A real mistake is hundreds.
    expect(worst.different, `after ${worst.after}`).toBeLessThan(20);
  });
}

test('an arrow, tall text and hard-pressed ink are drawn whole, and leave nothing behind when erased', async ({ page }) => {
  await page.goto('/');
  await page.waitForSelector('.library');
  await page.evaluate(async () => {
    const db = await import('/src/db/db.ts' as string);
    const record = { id: 'layer-test', title: 'L', color: '#c96f5c', createdAt: 1, updatedAt: 1, objectCount: 0, layout: 'infinite' };
    await db.replaceNotebook(record, { notebookId: 'layer-test', objects: [], camera: { x: 0, y: 0, zoom: 1 }, updatedAt: 1 }, []);
    location.hash = '#/n/layer-test';
  });
  await page.waitForSelector('.scene-canvas');
  const left = await page.evaluate(async () => {
    const { makeShape, boundsOfPoints } = await import('/src/canvas/geometry.ts' as string);
    const { measureText, TEXT_FONT } = await import('/src/canvas/text.ts' as string);
    const { useEditor } = await import('/src/state/editor.ts' as string);
    const canvas = document.querySelector<HTMLCanvasElement>('.scene-canvas')!;
    const image = async () => {
      for (let i = 0; i < 3; i++) await new Promise((done) => requestAnimationFrame(done));
      return canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    };
    const color = '#d64545';
    const points = [0, 1, 2, 3].map((i) => ({ x: 300 + i * 30, y: 300, p: 1 }));
    const { w, h } = measureText('Ågjpq', 90);
    const blank = await image();
    const left: Record<string, number> = {};
    for (const o of [
      makeShape('arrow', 'arrow', 300, 300, 200, 0, color, 'none', 8),
      { id: 'text', type: 'text', x: 300, y: 300, w, h, text: 'Ågjpq', fontSize: 90, color, fontFamily: TEXT_FONT, bbox: { x: 300, y: 300, w, h } },
      { id: 'ink', type: 'stroke', points, color, width: 40, bbox: boundsOfPoints(points, 21) },
    ]) {
      const count = (now: Uint8ClampedArray) => now.reduce((n, v, i) => n + Number(v !== blank[i]), 0);
      useEditor.getState().addObject(o);
      const kept = await image();
      document.dispatchEvent(new Event('visibilitychange'));
      const fresh = await image();
      left[`${o.id} cut off`] = kept.reduce((n, v, i) => n + Number(Math.abs(v - fresh[i]) > 60), 0);
      if (count(fresh) < 1000) left[`${o.id} not drawn`] = 1;
      useEditor.getState().undo();
      left[o.id] = count(await image());
    }
    return left;
  });
  expect(left).toEqual({ 'arrow cut off': 0, arrow: 0, 'text cut off': 0, text: 0, 'ink cut off': 0, ink: 0 });
});

test('a stroke grown a few points at a time looks the same as one drawn at once', async ({ page }) => {
  await page.goto('/');
  await page.waitForSelector('.library');
  const wrong = await page.evaluate(async () => {
    const { renderScene } = await import('/src/canvas/renderer.ts' as string);
    const context = () => Object.assign(document.createElement('canvas'), { width: 400, height: 300 }).getContext('2d')!;
    const [a, b] = [context(), context()];
    const draw = (ctx: CanvasRenderingContext2D, camera: object, objects: object[], draft?: object) => {
      renderScene(ctx, objects, camera, { width: 400, height: 300, dpr: 1, selected: [], draft });
      return ctx.getImageData(0, 0, 400, 300).data;
    };
    // Blending the kept picture may round a colour by a few of its 255 steps, which nobody sees.
    const same = (one: Uint8ClampedArray, two: Uint8ClampedArray) => one.every((v, i) => Math.abs(v - two[i]) <= 8);
    const wavy = (i: number) => ({ x: 200 + 150 * Math.cos(i / 9), y: 150 + 100 * Math.sin(i / 7), p: 0.5 + 0.5 * Math.sin(i * 1.7) });
    const sharp = (i: number) => ({ x: 40 + i * 1.3, y: i % 2 ? 60 : 200, p: (i % 5) / 4 });
    const still = (i: number) => ({ x: 200 + (i % 3 ? 0 : i / 5), y: 150, p: i % 2 });
    const camera = { x: 3.5, y: -7, zoom: 1.5 };
    const wrong: string[] = [];
    const check = (name: string, grown: any, view: object) => {
      const copy = { ...grown, points: [...grown.points] };
      if (!same(draw(a, view, [], grown), draw(b, view, [copy]))) wrong.push(`${name}, ${grown.points.length} points`);
    };
    for (const [name, at] of Object.entries({ wavy, sharp, still })) {
      for (const width of [1, 4.5, 20]) {
        const bbox = { x: 0, y: 0, w: 400, h: 300 };
        const stroke = { id: 's', type: 'stroke', color: '#1f1f1d', width, bbox, points: [at(0)] };
        // One by one at first, then several.
        for (let step = 0; stroke.points.length < 420; step++) {
          check(`${name} ${width}`, stroke, camera);
          for (let j = 0; j < (step < 12 ? 1 : 1 + (step % 25)); j++) stroke.points.push(at(stroke.points.length));
        }
        check(`${name} ${width}, all`, stroke, camera);
        stroke.points.length = 350;
        check(`${name} ${width}, cut short`, stroke, camera);
        const moved = { x: 40, y: 20, zoom: 1.6 };
        check(`${name} ${width}, moved page`, stroke, moved);
        check(`${name} ${width}, replaced`, { ...stroke, points: stroke.points.map((p) => ({ ...p, y: p.y + 9 })) }, moved);
      }
    }
    return wrong;
  });
  expect(wrong).toEqual([]);
});

test('a missing or broken picture does not hold up an export, and is looked up only once', async ({ page }) => {
  await page.goto('/');
  await page.waitForSelector('.library');
  const result = await page.evaluate(async () => {
    const { putAsset } = await import('/src/db/db.ts' as string);
    const { getImage, loadImage, resetImageCache } = await import('/src/canvas/images.ts' as string);
    // This WebKit cannot store blobs, so addresses stand in for them.
    URL.createObjectURL = (address) => address as unknown as string;
    const asset = { notebookId: 'n', mime: 'image/png', w: 1, h: 1 };
    await putAsset({ ...asset, id: 'good', blob: document.createElement('canvas').toDataURL() });
    await putAsset({ ...asset, id: 'broken', blob: 'data:image/png,broken' });
    let reads = 0;
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (key) {
      reads++;
      return get.call(this, key);
    };
    const start = performance.now();
    await Promise.all(['good', 'broken', 'missing'].map(loadImage));
    const quick = performance.now() - start < 2000;
    const loaded = ['good', 'broken', 'missing'].map((id) => !!getImage(id));
    for (let i = 0; i < 5; i++) {
      for (const id of ['broken', 'missing']) getImage(id);
      await new Promise((done) => setTimeout(done, 20));
    }
    const before = reads;
    resetImageCache();
    getImage('missing');
    await new Promise((done) => setTimeout(done, 50));
    return { quick, loaded, before, after: reads };
  });
  expect(result).toEqual({ quick: true, loaded: [true, false, false], before: 3, after: 4 });
});
