// Backup import/export wiring. Primary path on iOS is a plain file input
// (FS Access API is unsupported there); showOpenFilePicker is used when
// available as a progressive enhancement.

import { exportBackup, importBackup } from './db';
import type { BackupFile } from '../core/page-model';

export async function exportBackupFile(): Promise<File> {
  const data = await exportBackup();
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  const day = new Date().toISOString().slice(0, 10);
  return new File([bytes], `notes-backup-${day}.json`, { type: 'application/json' });
}

/** Share via the Web Share API where available (iOS), else download. */
export async function shareOrSaveBackup(): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = await exportBackupFile();
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
      throw e;
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return 'downloaded';
}

export async function importBackupFromFile(file: File): Promise<number> {
  const text = await file.text();
  const data = JSON.parse(text) as BackupFile;
  if (data.format !== 'local-notes' || !Array.isArray(data.notebooks)) {
    throw new Error('Not a valid backup file');
  }
  return importBackup(data);
}

/** Trigger the backup import flow via a file input. Resolves with the number
 *  of notebooks imported, or null if the user cancelled. */
export function pickBackupFile(): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      try {
        resolve(await importBackupFromFile(file));
      } catch (e) {
        reject(e);
      }
    };
    input.click();
  });
}
