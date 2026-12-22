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
