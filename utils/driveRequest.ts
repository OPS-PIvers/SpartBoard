import { authError } from './driveAuthErrors';

export const DRIVE_API_URL = 'https://www.googleapis.com/drive/v3';
export const DRIVE_UPLOAD_API_URL =
  'https://www.googleapis.com/upload/drive/v3';

const FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder';
const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_ATTEMPTS = 3;
const TIMEOUT_MESSAGE =
  'Google Drive request timed out. Please check your connection.';

let retryBaseMs = 500;

export class DriveTimeoutError extends Error {}

export type DriveTokenRefresher = () => Promise<string | null>;

export interface DriveRequestOptions {
  timeoutMs?: number;
  retryServerErrors?: boolean;
  serverErrorRetries?: number;
  timeoutMessage?: string;
}

export function driveQueryEscape(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export function sanitizeDriveFileName(title: string): string {
  return title.replace(/[/\\:*?"<>|]/g, '_').trim() || 'untitled';
}

function withAuth(
  headers: HeadersInit | undefined,
  token: string
): HeadersInit {
  const auth = `Bearer ${token}`;
  if (headers instanceof Headers || Array.isArray(headers)) {
    const next = new Headers(headers);
    next.set('Authorization', auth);
    return next;
  }
  return { ...(headers ?? {}), Authorization: auth };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  timeoutMessage: string
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const outer = init.signal;
  const onOuterAbort = () => controller.abort();
  outer?.addEventListener('abort', onOuterAbort);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (
      error instanceof Error &&
      error.name === 'AbortError' &&
      !outer?.aborted
    ) {
      throw new DriveTimeoutError(timeoutMessage, { cause: error });
    }
    throw error;
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onOuterAbort);
  }
}

export async function isRateLimited(res: Response): Promise<boolean> {
  if (res.status !== 403) return false;
  try {
    return /ratelimitexceeded/i.test(await res.clone().text());
  } catch {
    return false;
  }
}

const FOLDER_CACHE_MS = 10 * 60 * 1000;
const folderIds = new Map<string, { id: Promise<string>; at: number }>();

export class DriveSession {
  private token: string;
  private readonly refresh: DriveTokenRefresher | undefined;

  constructor(accessToken: string, refresh?: DriveTokenRefresher) {
    this.token = accessToken;
    this.refresh = refresh;
  }

  get accessToken(): string {
    return this.token;
  }

  async request(
    url: string,
    init: RequestInit = {},
    opts: DriveRequestOptions = {}
  ): Promise<Response> {
    const method = (init.method ?? 'GET').toUpperCase();
    const retryServerErrors = opts.retryServerErrors ?? method !== 'POST';
    const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const timeoutMessage = opts.timeoutMessage ?? TIMEOUT_MESSAGE;
    const serverErrorRetries = opts.serverErrorRetries ?? Infinity;
    let serverErrors = 0;
    let refreshed = false;
    for (let attempt = 1; ; attempt++) {
      const res = await fetchWithTimeout(
        url,
        { ...init, headers: withAuth(init.headers, this.token) },
        timeoutMs,
        timeoutMessage
      );
      if (res.status === 401 && this.refresh && !refreshed) {
        refreshed = true;
        const next = await this.refresh();
        if (!next) return res;
        this.token = next;
        attempt -= 1;
        continue;
      }
      const retryable =
        res.status === 429 ||
        (retryServerErrors &&
          res.status >= 500 &&
          serverErrors++ < serverErrorRetries) ||
        (await isRateLimited(res));
      if (res.ok || !retryable || attempt >= MAX_ATTEMPTS) return res;
      const delay = retryBaseMs * 2 ** (attempt - 1);
      if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    }
  }

  async findFolder(name: string, parentId?: string): Promise<string | null> {
    let q = `name = '${driveQueryEscape(name)}' and mimeType = '${FOLDER_MIME_TYPE}' and trashed = false`;
    if (parentId) q += ` and '${driveQueryEscape(parentId)}' in parents`;
    const res = await this.request(
      `${DRIVE_API_URL}/files?q=${encodeURIComponent(q)}&fields=files(id)`
    );
    if (
      res.status === 401 ||
      (res.status === 403 && !(await isRateLimited(res)))
    ) {
      throw authError('Google Drive access expired. Please sign in again.');
    }
    if (!res.ok) {
      throw new Error(`Failed to list Drive folders (${res.status})`);
    }
    const data = (await res.json()) as { files?: { id: string }[] };
    return data.files?.[0]?.id ?? null;
  }

  getOrCreateFolder(name: string, parentId?: string): Promise<string> {
    const key = `${this.token}\u0000${parentId ?? ''}\u0000${name}`;
    const cached = folderIds.get(key);
    if (cached && Date.now() - cached.at < FOLDER_CACHE_MS) return cached.id;
    const lookup = (async () => {
      const found = await this.findFolder(name, parentId);
      if (found) return found;
      const res = await this.request(`${DRIVE_API_URL}/files`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          mimeType: FOLDER_MIME_TYPE,
          ...(parentId ? { parents: [parentId] } : {}),
        }),
      });
      if (!res.ok) throw new Error(`Failed to create folder ${name} in Drive`);
      return ((await res.json()) as { id: string }).id;
    })();
    folderIds.set(key, { id: lookup, at: Date.now() });
    lookup.catch(() => folderIds.delete(key));
    return lookup;
  }

  async getOrCreateFolderPath(
    rootName: string,
    segments: readonly string[]
  ): Promise<string> {
    let parentId = await this.getOrCreateFolder(rootName);
    for (const part of segments) {
      if (part) parentId = await this.getOrCreateFolder(part, parentId);
    }
    return parentId;
  }

  forgetFolders(): void {
    const prefix = `${this.token}\u0000`;
    for (const key of folderIds.keys()) {
      if (key.startsWith(prefix)) folderIds.delete(key);
    }
  }
}

export const resetDriveRequestStateForTests = (backoffMs = 0): void => {
  folderIds.clear();
  retryBaseMs = backoffMs;
};
