// Notebook list view: header (new/import/export) + rows. Opens the editor
// when a notebook is tapped; rename/delete inline.

import {
  loadNotebooks,
  createNotebook,
  deleteNotebook,
  renameNotebook,
  loadPages,
} from '../storage/db';
import { shareOrSaveBackup, importBackupFromFile } from '../storage/import-export';
import type { NotebookMeta } from '../core/page-model';
import { openEditor } from './editor';

export async function listNotebooksView(root: HTMLElement): Promise<void> {
  const view = document.createElement('div');
  view.className = 'list-view';

  const header = document.createElement('div');
  header.className = 'list-header';
  const title = document.createElement('h1');
  title.textContent = 'Notebooks';

  const btnNew = document.createElement('button');
  btnNew.className = 'btn btn-primary';
  btnNew.textContent = 'New';

  const btnImport = document.createElement('button');
  btnImport.className = 'btn';
  btnImport.textContent = 'Import';

  const btnExport = document.createElement('button');
  btnExport.className = 'btn';
  btnExport.textContent = 'Export';

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = '.json,application/json';
  fileInput.style.display = 'none';
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    fileInput.value = '';
    if (!f) return;
    try {
      const count = await importBackupFromFile(f);
      await render();
      alert(`Imported ${count} notebook${count === 1 ? '' : 's'}.`);
    } catch (err) {
      console.error(err);
      alert('Import failed: not a valid backup file.');
    }
  });

  header.append(title, btnNew, btnImport, btnExport, fileInput);
  const body = document.createElement('div');
  body.className = 'list-body';
  view.append(header, body);
  root.replaceChildren(view);

  async function render(): Promise<void> {
    const notebooks = await loadNotebooks();
    body.replaceChildren();
    if (notebooks.length === 0) {
      const hint = document.createElement('div');
      hint.className = 'empty-hint';
      hint.textContent = 'No notebooks yet. Tap New to start.';
      body.append(hint);
      return;
    }
    for (const nb of notebooks) {
      body.append(await makeRow(nb));
    }
  }

  async function makeRow(nb: NotebookMeta): Promise<HTMLElement> {
    const row = document.createElement('div');
    row.className = 'notebook-row';

    const open = document.createElement('button');
    open.className = 'notebook-open';
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = nb.name;
    const meta = document.createElement('div');
    meta.className = 'meta';
    try {
      const pages = await loadPages(nb.id);
      meta.textContent = `${pages.length} page${pages.length === 1 ? '' : 's'}`;
    } catch {
      meta.textContent = '';
    }
    open.append(name, meta);
    open.addEventListener('click', () => openEditor(root, render, nb.id));

    const renameBtn = document.createElement('button');
    renameBtn.className = 'btn';
    renameBtn.textContent = 'Rename';
    renameBtn.addEventListener('click', async () => {
      const next = prompt('Notebook name:', nb.name);
      if (next === null) return;
      await renameNotebook(nb.id, next);
      await render();
    });

    const delBtn = document.createElement('button');
    delBtn.className = 'btn btn-danger';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async () => {
      if (!confirm(`Delete "${nb.name}" and all its pages?`)) return;
      await deleteNotebook(nb.id);
      await render();
    });

    row.append(open, renameBtn, delBtn);
    return row;
  }

  btnNew.addEventListener('click', async () => {
    const name = prompt('Notebook name:') ?? 'Notebook';
    const nb = await createNotebook(name.trim() || 'Notebook');
    await render();
    openEditor(root, render, nb.id);
  });

  btnImport.addEventListener('click', () => fileInput.click());

  btnExport.addEventListener('click', async () => {
    try {
      const result = await shareOrSaveBackup();
      if (result === 'cancelled') return; // user dismissed
    } catch (err) {
      console.error(err);
      alert('Export failed.');
    }
  });

  await render();
}
