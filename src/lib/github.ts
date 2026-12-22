/** The few GitHub REST calls sync needs. The token is only ever sent to this host. */
const API = 'https://api.github.com';

export interface GitHubSettings {
  token: string;
  /** "owner/name" */
  repo: string;
}

export interface RemoteFile {
  id: string;
  title: string;
  path: string;
  sha: string;
}

const FOLDER = 'notebooks';
const NAME = /^(.*)--([A-Za-z0-9-]{8,64})\.notes\.json$/;

export function remotePath(title: string, id: string): string {
  const safe =
    title
      .replace(/[\\/:*?"<>|#%\u0000-\u001f]+/g, ' ')
      .trim()
      .slice(0, 60)
      // Half an emoji left by the cut cannot go in a URL.
      .replace(/[\ud800-\udbff]$/, '') || 'notebook';
  return `${FOLDER}/${safe}--${id}.notes.json`;
}

export function parseRemote(entry: { name: string; path: string; sha: string }): RemoteFile | null {
  const match = NAME.exec(entry.name);
  return match ? { title: match[1], id: match[2], path: entry.path, sha: entry.sha } : null;
}

/** Base64 of the UTF-8 bytes; chunked so large notebooks don't overflow the stack. */
export function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

class GitHubError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

function explain(status: number): string {
  if (status === 401) return 'GitHub rejected the token. It may have expired.';
  if (status === 403) return 'GitHub refused. Check the token has Contents: Read and write, or wait if you made many requests.';
  if (status === 404) return "Repository not found. Check its name, and that the token's Repository access includes it.";
  if (status === 409 || status === 422) return 'The file changed on GitHub while uploading. Try again.';
  return `GitHub returned an error (${status}).`;
}

async function request(token: string, url: string, init: RequestInit & { raw?: boolean } = {}) {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      // A cached answer would hide changes made on another device.
      cache: 'no-store',
      headers: {
        Accept: init.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
    });
  } catch {
    throw new GitHubError('Could not reach GitHub. Check your internet connection.', 0);
  }
  if (!response.ok) throw new GitHubError(explain(response.status), response.status);
  return response;
}

function call(settings: GitHubSettings, path: string, init: RequestInit & { raw?: boolean } = {}) {
  const repo = settings.repo.split('/').map(encodeURIComponent).join('/');
  return request(settings.token, `${API}/repos/${repo}${path}`, init);
}

/** The account the token belongs to. */
export async function tokenOwner(token: string): Promise<string> {
  return (await (await request(token, `${API}/user`)).json()).login;
}

const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

/** Throws unless the repository is private and writable. */
export async function checkRepo(settings: GitHubSettings): Promise<void> {
  const repo = await (await call(settings, '')).json();
  if (!repo.private) throw new GitHubError('That repository is public, so anyone could read your notes. Use a private one.', 0);
  if (repo.permissions && !repo.permissions.push) throw new GitHubError('This token cannot write to that repository.', 0);
}

export async function listFiles(settings: GitHubSettings): Promise<RemoteFile[]> {
  try {
    const entries = await (await call(settings, `/contents/${FOLDER}`)).json();
    return entries.map(parseRemote).filter(Boolean) as RemoteFile[];
  } catch (err) {
    // No folder yet. (A wrong repository is caught by checkRepo.)
    if (err instanceof GitHubError && err.status === 404) return [];
    throw err;
  }
}

export async function readFile(settings: GitHubSettings, path: string): Promise<string> {
  return (await call(settings, `/contents/${encodePath(path)}`, { raw: true })).text();
}

/** `sha` must be the current one when replacing, so a racing write fails. Returns the new sha. */
export async function writeFile(settings: GitHubSettings, path: string, text: string, sha?: string): Promise<string> {
  const response = await call(settings, `/contents/${encodePath(path)}`, {
    method: 'PUT',
    body: JSON.stringify({ message: `Update ${path}`, content: toBase64(text), sha }),
  });
  return (await response.json()).content.sha;
}

export async function removeFile(settings: GitHubSettings, path: string, sha: string): Promise<void> {
  await call(settings, `/contents/${encodePath(path)}`, {
    method: 'DELETE',
    body: JSON.stringify({ message: `Remove ${path}`, sha }),
  });
}
