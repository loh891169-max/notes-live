import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { GitHubSettings, RemoteFile } from '../lib/github';
import { connect, disconnect, download, listRemote, loadSettings, type Status } from '../lib/sync';
import { Modal } from './Modal';

const STATUS: Record<Status, string> = {
  new: 'Not on this device',
  newer: 'Changed on GitHub',
  current: 'Up to date',
  edited: 'Changed here, not uploaded',
};

export function GitHubDialog({ onClose, onReceived }: { onClose: () => void; onReceived: () => void }) {
  const [settings, setSettings] = useState<GitHubSettings | null>(loadSettings);
  const [files, setFiles] = useState<Array<RemoteFile & { status: Status }> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      console.error(err);
      setError((err as Error).message);
    }
    setBusy(false);
  }, []);

  const refresh = useCallback(
    (current: GitHubSettings) => run(async () => setFiles(await listRemote(current))),
    [run],
  );

  useEffect(() => {
    if (settings) void refresh(settings);
  }, [settings, refresh]);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const next = {
      repo: String(form.get('repo')).trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/*$/, ''),
      token: String(form.get('token')).trim(),
    };
    void run(async () => {
      await connect(next);
      setSettings(next);
    });
  }

  const get = (file: RemoteFile) =>
    run(async () => {
      if (await download(settings!, file, (q) => window.confirm(q))) onReceived();
      setFiles(await listRemote(settings!));
    });

  return (
    <Modal title="GitHub" onClose={onClose}>
      {error && (
        <div className="error-banner" role="alert">
          {error}
        </div>
      )}

      {!settings ? (
        <form onSubmit={submit}>
          <p className="modal-text">
            Keep notebooks in a <strong>private</strong> repository of yours to open them on other devices. Create a
            fine-grained token limited to that one repository, with Contents set to Read and write.
          </p>
          <label className="field">
            <span>Repository</span>
            <input name="repo" placeholder="your-name/my-notes" pattern=".+/.+" required autoCapitalize="off" />
          </label>
          <label className="field">
            <span>Access token</span>
            <input name="token" type="password" required autoComplete="off" />
          </label>
          <p className="layout-hint">The token is saved in this browser. Don't connect on a shared computer.</p>
          <div className="modal-foot">
            <a className="btn ghost" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">
              Create a token
            </a>
            <button className="btn primary" disabled={busy}>
              {busy ? 'Checking…' : 'Connect'}
            </button>
          </div>
        </form>
      ) : (
        <>
          <p className="modal-text">
            Connected to <strong>{settings.repo}</strong>. Upload a notebook with the arrow button on its card.
          </p>
          {busy && <p className="layout-hint">Working…</p>}
          {files?.length === 0 && <p className="layout-hint">Nothing uploaded yet.</p>}
          <ul className="remote-list">
            {files?.map((file) => (
              <li key={file.id}>
                <div>
                  <strong>{file.title}</strong>
                  <span>{STATUS[file.status]}</span>
                </div>
                <button className="btn ghost small" disabled={busy} onClick={() => void get(file)}>
                  Get
                </button>
              </li>
            ))}
          </ul>
          <div className="modal-foot">
            <button
              className="btn ghost"
              onClick={() => {
                disconnect();
                setSettings(null);
                setFiles(null);
                setError(null);
              }}
            >
              Disconnect
            </button>
            <button className="btn ghost" disabled={busy} onClick={() => void refresh(settings)}>
              Refresh
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
