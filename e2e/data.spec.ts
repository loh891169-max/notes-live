import { expect, test as base, type Page } from '@playwright/test';

// WebKit only stores pictures in IndexedDB with a profile on disk, not in the private one tests normally get.
const test = base.extend({
  context: async ({ playwright }, use, info) => {
    const context = await playwright.webkit.launchPersistentContext(info.outputPath('profile'), info.project.use);
    await use(context);
    await context.close();
  },
});

const ID = 'data-test-1';
const BLUE = '#0000ff';

/** Stores a notebook with these objects, and a blue picture with the id `blue` if wanted. */
const store = (page: Page, objects: object[] = [], picture = false) =>
  page.evaluate(
    async ([id, objects, picture, color]) => {
      const db = await import('/src/db/db.ts' as string);
      const record = { id, title: 'Data', color: '#c96f5c', createdAt: 1, updatedAt: 1, objectCount: 0, layout: 'infinite' };
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 50;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = color as string;
      ctx.fillRect(0, 0, 50, 50);
      const blob = await new Promise((done) => canvas.toBlob(done));
      const assets = picture ? [{ id: 'blue', notebookId: id, blob, mime: 'image/png', w: 50, h: 50 }] : [];
      await db.replaceNotebook(record, { notebookId: id, objects, camera: { x: 0, y: 0, zoom: 1 }, updatedAt: 1 }, assets);
    },
    [ID, objects, picture, BLUE] as const,
  );

const open = async (page: Page) => {
  await page.evaluate((id) => (location.hash = `#/n/${id}`), ID);
  await page.waitForSelector('.scene-canvas');
  await page.evaluate(async () => {
    (window as any).editor = (await import('/src/state/editor.ts' as string)).useEditor;
  });
};

const state = (page: Page) =>
  page.evaluate(() => {
    const { objects, tool, status, notebookId } = (window as any).editor.getState();
    return { ids: objects.map((o: any) => o.id) as string[], count: objects.length as number, tool, status, notebookId };
  });

const set = (page: Page, value: object) => page.evaluate((v) => (window as any).editor.setState(v), value);

const drag = async (page: Page, x1: number, y1: number, x2: number, y2: number) => {
  const box = (await page.locator('.scene-canvas').boundingBox())!;
  await page.mouse.move(box.x + x1, box.y + y1);
  await page.mouse.down();
  await page.mouse.move(box.x + x2, box.y + y2, { steps: 8 });
  await page.mouse.up();
};

const back = async (page: Page) => {
  await page.getByRole('button', { name: 'Back to notebooks' }).click();
  await page.waitForSelector('.notebook-card');
};

const image = (x: number) => ({ id: 'pic', type: 'image', x, y: 300, w: 200, h: 200, assetId: 'blue', bbox: { x, y: 300, w: 200, h: 200 } });
const line = (id: string, y: number) => ({
  id, type: 'stroke', points: [{ x: 350, y }, { x: 450, y }], color: '#d64545', width: 4, bbox: { x: 347, y: y - 3, w: 106, h: 6 },
});

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.waitForSelector('.library');
});

test('saving works again after the browser drops the database connection', async ({ page }) => {
  await page.addInitScript(() => {
    const open = indexedDB.open.bind(indexedDB);
    IDBFactory.prototype.open = (...args) => {
      const request = open(...args);
      request.addEventListener('success', () => ((window as any).connection = request.result));
      return request;
    };
  });
  await page.reload();
  await store(page);
  await open(page);
  // What iPadOS does to an app left in the background.
  await page.evaluate(() => {
    const { connection } = window as any;
    connection.close();
    connection.dispatchEvent(new Event('close'));
  });
  await set(page, { tool: 'pen' });
  await drag(page, 200, 200, 400, 300);
  await expect.poll(async () => (await state(page)).status).toBe('saved');
});

test('editing a cover keeps changes made to the notebook since the library was shown', async ({ page }) => {
  await store(page);
  await page.reload();
  // Another tab picks a page background.
  await page.evaluate(async (id) => {
    const db = await import('/src/db/db.ts' as string);
    await db.putNotebook({ ...(await db.getNotebook(id)), paper: { pattern: 'grid', color: '#1c2740' } });
  }, ID);
  await page.getByRole('button', { name: 'Edit notebook Data' }).click();
  await page.getByLabel('Name').fill('Renamed');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('button', { name: 'Open Renamed' })).toBeVisible();
  const stored = await page.evaluate(async (id) => (await import('/src/db/db.ts' as string)).getNotebook(id), ID);
  expect(stored).toMatchObject({ title: 'Renamed', paper: { pattern: 'grid', color: '#1c2740' } });
});

test('a double tap on Create notebook makes one notebook', async ({ page }) => {
  await page.getByRole('button', { name: /first notebook/ }).click();
  await page.getByRole('button', { name: 'Create notebook' }).evaluate((el: HTMLElement) => {
    el.click();
    el.click();
  });
  await page.waitForSelector('.scene-canvas');
  const count = await page.evaluate(async () => (await (await import('/src/db/db.ts' as string)).listNotebooks()).length);
  expect(count).toBe(1);
});

test('a notebook that cannot be created says so', async ({ page }) => {
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });
  await page.getByRole('button', { name: /first notebook/ }).click();
  await page.getByRole('button', { name: 'Create notebook' }).click();
  await expect(page.locator('.error-banner')).toContainText('Could not create');
});

test('browser shortcuts such as Ctrl+R do not switch the tool', async ({ page }) => {
  await store(page);
  await open(page);
  await set(page, { tool: 'pen' });
  // Made up, so the browser does not act on them itself.
  for (const key of ['r', 'v', 't', 'p', 'e']) {
    await page.evaluate((key) => window.dispatchEvent(new KeyboardEvent('keydown', { key, metaKey: true })), key);
    expect((await state(page)).tool).toBe('pen');
  }
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r' })));
  expect((await state(page)).tool).toBe('shape');
});

test('erasing inside a drawn box keeps the box, erasing its edge removes it', async ({ page }) => {
  const shape = (id: string, kind: string, x: number, y: number, w: number, h: number) => ({
    id, type: 'shape', shape: kind, x, y, w, h, stroke: '#1f1f1d', fill: 'none', strokeWidth: 2.5, bbox: { x: x - 2, y: y - 2, w: w + 4, h: h + 4 },
  });
  await store(page, [line('inside', 300), shape('box', 'rect', 300, 200, 200, 200), shape('oval', 'ellipse', 250, 150, 300, 300), shape('arrow', 'arrow', 300, 200, 200, 200)]);
  await open(page);
  await set(page, { tool: 'eraser-object', eraserSize: 10 });
  await drag(page, 440, 290, 440, 310);
  expect((await state(page)).ids).toEqual(['box', 'oval', 'arrow']);
  await drag(page, 490, 250, 510, 250);
  expect((await state(page)).ids).toEqual(['oval', 'arrow']);
  await drag(page, 400, 290, 400, 310);
  expect((await state(page)).ids).toEqual(['oval']);
  await drag(page, 540, 300, 560, 300);
  expect((await state(page)).ids).toEqual([]);
});

test('Enter that picks a word while typing Japanese or Chinese does not end the text', async ({ page }) => {
  await store(page);
  await open(page);
  await set(page, { tool: 'text' });
  const box = (await page.locator('.scene-canvas').boundingBox())!;
  await page.mouse.click(box.x + 300, box.y + 300);
  const text = page.locator('.text-editor');
  await expect(text).toBeFocused();
  await text.fill('漢字');
  const enter = (keyCode: number) =>
    text.evaluate((el, keyCode) => {
      const e = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
      Object.defineProperty(e, 'keyCode', { value: keyCode });
      el.dispatchEvent(e);
    }, keyCode);
  await enter(229);
  await expect(text).toBeVisible();
  await enter(13);
  await expect(text).toBeHidden();
  expect((await state(page)).count).toBe(1);
});

test('the library preview shows pictures that were never scrolled into view', async ({ page }) => {
  await store(page, [image(5000)], true);
  await open(page);
  await set(page, { tool: 'pen' });
  await page.waitForTimeout(300);
  await drag(page, 200, 200, 400, 300);
  await back(page);
  const blue = await page.locator('.cover img').evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let n = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] < 90 && data[i + 1] < 90 && data[i + 2] > 180) n++;
    return n;
  });
  expect(blue).toBeGreaterThan(20);
});

test('a deleted picture can be undone, and frees its storage once the notebook is left', async ({ page }) => {
  const kept = () => page.evaluate(async () => Boolean(await (await import('/src/db/db.ts' as string)).getAsset('blue')));
  await store(page, [image(300), line('ink', 200)], true);
  await open(page);
  const remove = () => page.evaluate(() => {
    const { setSelection, deleteSelected } = (window as any).editor.getState();
    setSelection(['pic']);
    deleteSelected();
  });
  await remove();
  await page.evaluate(() => (window as any).editor.getState().undo());
  await back(page);
  expect(await kept()).toBe(true);
  await open(page);
  await remove();
  expect(await kept()).toBe(true);
  await back(page);
  await expect.poll(kept).toBe(false);
});

test('a picture still loading when the notebook is left does not land in the next one', async ({ page }) => {
  await store(page);
  await open(page);
  const count = await page.evaluate(async () => {
    const { insertImage } = await import('/src/lib/insertImage.ts' as string);
    const canvas = document.createElement('canvas');
    const blob = (await new Promise((done) => canvas.toBlob(done))) as Blob;
    const adding = insertImage(new File([blob], 'a.png', { type: 'image/png' }), { x: 0, y: 0 });
    (window as any).editor.setState({ notebookId: 'another-one' });
    await adding;
    return (window as any).editor.getState().objects.length;
  });
  expect(count).toBe(0);
});

test('notebooks from before objects had their own store open, and a save writes only what changed', async ({ page }) => {
  // A page of the same site that does not run the app.
  await page.goto('/sw.js');
  await page.evaluate(
    async ([id, objects]) => {
      await new Promise((done) => (indexedDB.deleteDatabase('notes-live').onsuccess = done));
      const db = await new Promise<IDBDatabase>((done) => {
        const request = indexedDB.open('notes-live', 1);
        request.onupgradeneeded = () => {
          request.result.createObjectStore('notebooks', { keyPath: 'id' }).createIndex('by-updated', 'updatedAt');
          request.result.createObjectStore('scenes', { keyPath: 'notebookId' });
          request.result.createObjectStore('assets', { keyPath: 'id' }).createIndex('by-notebook', 'notebookId');
        };
        request.onsuccess = () => done(request.result);
      });
      const tx = db.transaction(['notebooks', 'scenes'], 'readwrite');
      tx.objectStore('notebooks').put({ id, title: 'Data', color: '#c96f5c', createdAt: 1, updatedAt: 1, objectCount: 3 });
      tx.objectStore('scenes').put({ notebookId: id, objects, camera: { x: 0, y: 0, zoom: 1 }, updatedAt: 1, rev: 7 });
      await new Promise((done) => (tx.oncomplete = done));
      db.close();
    },
    [ID, [line('c', 100), line('a', 200), line('b', 300)]] as const,
  );
  await page.goto('/');
  await page.waitForSelector('.notebook-card');
  await open(page);
  expect((await state(page)).ids).toEqual(['c', 'a', 'b']);

  const stored = () => page.evaluate(async (id) => (await import('/src/db/db.ts' as string)).loadScene(id), ID);
  const saved = async (ids: string[]) => {
    await expect.poll(async () => (await stored()).objects.map((o: any) => o.id)).toEqual(ids);
  };
  const edit = (code: string) => page.evaluate((code) => new Function('s', code)((window as any).editor.getState()), code);
  await edit("s.commitObjects([...s.objects, { ...s.objects[0], id: 'd' }])");
  await saved(['c', 'a', 'b', 'd']);

  // From here on only the stroke that changed is written.
  await page.evaluate(() => {
    const { put } = IDBObjectStore.prototype;
    (window as any).puts = [];
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === 'objects') (window as any).puts.push(value.id);
      return key === undefined ? put.call(this, value) : put.call(this, value, key);
    };
  });
  // Changed in the middle, as the pixel eraser does, then removed, then brought back.
  await edit("s.commitObjects(s.objects.flatMap((o) => (o.id === 'a' ? [{ ...o, id: 'a1' }, { ...o, id: 'a2' }] : o)))");
  await saved(['c', 'a1', 'a2', 'b', 'd']);
  await edit("s.commitObjects(s.objects.filter((o) => o.id !== 'c').map((o) => (o.id === 'b' ? { ...o, color: '#2f6fbf' } : o)))");
  await saved(['a1', 'a2', 'b', 'd']);
  expect((await stored()).objects[2].color).toBe('#2f6fbf');
  await edit('s.undo()');
  await saved(['c', 'a1', 'a2', 'b', 'd']);
  expect(await page.evaluate(() => (window as any).puts)).toEqual(['a1', 'a2', 'b', 'c', 'b']);

  await page.reload();
  await page.waitForSelector('.scene-canvas');
  await saved(['c', 'a1', 'a2', 'b', 'd']);
  // Nothing is left behind once the notebook is deleted.
  const left = await page.evaluate(async (id) => {
    await (await import('/src/db/db.ts' as string)).deleteNotebook(id);
    const db = await new Promise<IDBDatabase>((done) => {
      const request = indexedDB.open('notes-live');
      request.onsuccess = () => done(request.result);
    });
    return new Promise((done) => (db.transaction('objects').objectStore('objects').count().onsuccess = (e: any) => done(e.target.result)));
  }, ID);
  expect(left).toBe(0);
});

test('a rename in another tab survives drawing here, and shows here', async ({ page }) => {
  await store(page);
  await open(page);
  await page.evaluate(async (id) => (await import('/src/db/db.ts' as string)).updateNotebook(id, { title: 'Renamed', color: '#6f8f72' }), ID);
  await set(page, { tool: 'pen' });
  const stored = () => page.evaluate(async (id) => (await import('/src/db/db.ts' as string)).getNotebook(id), ID);
  for (const count of [1, 2]) {
    await drag(page, 200, 100 * count, 400, 100 * count);
    await expect.poll(stored).toMatchObject({ title: 'Renamed', color: '#6f8f72', objectCount: count });
  }
  await expect(page.getByLabel('Notebook title')).toHaveValue('Renamed');
  // A title typed here still wins.
  await page.getByLabel('Notebook title').fill('Typed here');
  await expect.poll(stored).toMatchObject({ title: 'Typed here' });
});

test('swiping back asks before losing work that could not be saved', async ({ page }) => {
  await store(page);
  await open(page);
  await set(page, { tool: 'pen' });
  await page.evaluate(() => {
    const { put } = IDBObjectStore.prototype;
    (window as any).freeSpace = () => (IDBObjectStore.prototype.put = put);
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });
  await drag(page, 200, 200, 400, 300);
  await expect.poll(async () => (await state(page)).status).toBe('full');
  let asked = 0;
  page.on('dialog', (dialog) => {
    asked++;
    void dialog.dismiss();
  });
  await page.evaluate(() => history.back());
  await expect.poll(() => asked).toBe(1);
  await expect(page).toHaveURL(new RegExp(ID));
  expect((await state(page)).count).toBe(1);
  // Once there is room again, the next stroke saves both.
  await page.evaluate(() => (window as any).freeSpace());
  await drag(page, 200, 400, 400, 500);
  await expect.poll(async () => (await state(page)).status).toBe('saved');
  await page.evaluate(() => history.back());
  await page.waitForSelector('.notebook-card');
  expect(asked).toBe(1);
});

test('holding an arrow key is one undo step, and is saved', async ({ page }) => {
  await store(page, [line('ink', 200)]);
  await open(page);
  await set(page, { selectedIds: ['ink'] });
  // Pressing a key that is already down repeats it.
  for (let i = 0; i < 100; i++) await page.keyboard.down('ArrowRight');
  await page.keyboard.up('ArrowRight');
  const x = () => page.evaluate(() => (window as any).editor.getState().objects[0].bbox.x);
  const storedX = () => page.evaluate(async (id) => (await (await import('/src/db/db.ts' as string)).loadScene(id)).objects[0].bbox.x, ID);
  expect(await x()).toBeCloseTo(447);
  await expect.poll(storedX).toBeCloseTo(447);
  expect(await page.evaluate(() => (window as any).editor.getState().past.length)).toBe(1);
  await page.evaluate(() => (window as any).editor.getState().undo());
  expect(await x()).toBe(347);
  await expect.poll(storedX).toBe(347);
});

test('a double click edits text with the select tool, not while drawing', async ({ page }) => {
  await store(page, [
    { id: 'words', type: 'text', x: 300, y: 300, w: 200, h: 60, text: 'Hello', fontSize: 40, color: '#1f1f1d', fontFamily: 'old', bbox: { x: 300, y: 300, w: 200, h: 60 } },
  ]);
  await open(page);
  const box = (await page.locator('.scene-canvas').boundingBox())!;
  const at = [box.x + 330, box.y + 325] as const;
  const text = page.locator('.text-editor');
  await set(page, { tool: 'pen' });
  await page.mouse.dblclick(...at);
  await expect.poll(async () => (await state(page)).count).toBe(3);
  expect((await state(page)).tool).toBe('pen');
  await expect(text).toBeHidden();
  await set(page, { tool: 'select' });
  await page.mouse.dblclick(...at);
  await expect(text).toHaveValue('Hello');
  await text.press('Escape');
  await expect(text).toBeHidden();
  // The text tool needs one click.
  await set(page, { tool: 'text' });
  await page.mouse.click(...at);
  await expect(text).toHaveValue('Hello');
});

test('a notebook that cannot be read is not called deleted', async ({ page }) => {
  await store(page);
  await page.evaluate((id) => {
    IDBObjectStore.prototype.get = () => {
      throw new DOMException('broken', 'UnknownError');
    };
    location.hash = `#/n/${id}`;
  }, ID);
  await expect(page.getByRole('heading')).toHaveText('Could not open this notebook');
  await page.getByRole('button', { name: 'Back to notebooks' }).click();
  await page.waitForSelector('.library');
  await page.evaluate((id) => (location.hash = `#/n/${id}`), ID);
  await page.getByRole('button', { name: 'Reload' }).click();
  await page.waitForSelector('.scene-canvas');
  // One that is really gone still says so.
  await page.evaluate(() => (location.hash = '#/n/gone'));
  await expect(page.getByRole('heading')).toHaveText('Notebook not found');
});

test('a malformed address opens the library', async ({ page }) => {
  await page.goto('/#/n/%');
  await page.reload();
  await expect(page.locator('.library')).toBeVisible();
});

test('a tab that is out of date says so and does not save over the newer notebook', async ({ page, context }) => {
  await store(page, [line('ink', 500)]);
  const stale = await context.newPage();
  await stale.goto('/');
  await open(stale);
  await open(page);
  const stored = () =>
    page.evaluate(async (id) => (await (await import('/src/db/db.ts' as string)).loadScene(id)).objects.map((o: any) => o.id), ID);
  await set(page, { tool: 'pen' });
  await drag(page, 200, 200, 400, 300);
  const { ids } = await state(page);
  expect(ids).toHaveLength(2);
  await expect.poll(stored).toEqual(ids);

  await set(stale, { tool: 'pen' });
  await drag(stale, 200, 400, 400, 450);
  await expect(stale.locator('.notice')).toContainText('changed in another tab');
  // Nor does it with the next stroke.
  await drag(stale, 200, 600, 400, 650);
  expect(await state(stale)).toMatchObject({ count: 3, status: 'conflict' });
  expect(await stored()).toEqual(ids);
});
