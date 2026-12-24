import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { tokenOwner, type GitHubSettings, type RemoteFile } from '../lib/github';
import { connect, disconnect, download, listRemote, loadSettings, type Status } from '../lib/sync';
import { Modal } from './Modal';

const NEW_REPO = 'https://github.com/new?name=my-notes&visibility=private';
// Opens GitHub's form with the name, a year's lifetime and Contents: Read and write already set.
const NEW_TOKEN =
  'https://github.com/settings/personal-access-tokens/new?name=Notes+Live&description=Sync+notebooks+from+Notes+Live&expires_in=366&contents=write';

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
      // Just the name: the repository is in the token's own account.
      if (!next.repo.includes('/')) next.repo = `${await tokenOwner(next.token)}/${next.repo}`;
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
          <p className="modal-text">Keep notebooks in a private GitHub repository of yours to open them on other devices.</p>
          <ol className="modal-text">
            <li>
              <a href={NEW_REPO} target="_blank" rel="noreferrer">
                Create a private repository
              </a>{' '}
              for your notes.
            </li>
            <li>
              <a href={NEW_TOKEN} target="_blank" rel="noreferrer">
                Create a token
              </a>
              . It opens filled in. Under <strong>Repository access</strong>, choose <strong>Only select repositories</strong>{' '}
              and pick that repository, then generate and copy the token.
            </li>
            <li>Enter both below.</li>
          </ol>
          <label className="field">
            <span>Repository</span>
            <input name="repo" placeholder="my-notes" required autoCapitalize="off" autoCorrect="off" spellCheck={false} />
          </label>
          <label className="field">
            <span>Access token</span>
            <input name="token" type="password" required autoComplete="off" />
          </label>
          <p className="layout-hint">The token is saved in this browser. Don't connect on a shared computer.</p>
          <div className="modal-foot">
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
          {/* One line for every state, so that a refresh does not move the list. */}
          <p className="layout-hint" role="status">
            {busy ? 'Working…' : files && (files.length ? 'Notebooks on GitHub' : 'Nothing uploaded yet.')}
          </p>
          <ul className="remote-list">
            {files?.map((file) => (
              <li key={file.path}>
                <div>
                  <strong>{file.title}</strong>
                  <span>{STATUS[file.status]}</span>
                </div>
                <button className="btn ghost small" aria-disabled={busy} onClick={() => !busy && void get(file)}>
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
            {/* Not `disabled`, which would drop keyboard focus. */}
            <button className="btn ghost" aria-disabled={busy} onClick={() => !busy && void refresh(settings)}>
              Refresh
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
