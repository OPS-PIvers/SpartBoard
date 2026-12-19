export type ApiFailure =
  | 'signed-out'
  | 'no-access'
  | 'not-set-up'
  | 'not-found'
  | 'offline'
  /** The tour needs a newer extension (WEB_TOURS_CROSS_SITE.md X14). */
  | 'needs-update';

export type TourFailure =
  | ApiFailure
  /** Chrome is signed in, but not with a district account. */
  | 'wrong-profile';

export type ApiResult<T> =
  | { ok: true; value: T }
  /** `message` is the server's own wording for a refusal, when it sent one. */
  | { ok: false; why: ApiFailure; message?: string };

const MAX_MESSAGE_CHARS = 200;

async function refusalOf(
  res: Response
): Promise<{ message?: string; needsUpdate: boolean }> {
  try {
    const body = (await res.json()) as {
      error?: unknown;
      code?: unknown;
    } | null;
    const text = typeof body?.error === 'string' ? body.error.trim() : '';
    return {
      ...(text ? { message: text.slice(0, MAX_MESSAGE_CHARS) } : {}),
      needsUpdate: body?.code === 'needs-update',
    };
  } catch {
    return { needsUpdate: false };
  }
}

export interface ApiDeps {
  base: string;
  getToken: (interactive: boolean) => Promise<string | null>;
  dropToken: (token: string) => Promise<void>;
  fetch: typeof fetch;
  online?: () => boolean;
}

const failureFor = (status: number): ApiFailure =>
  status === 401
    ? 'signed-out'
    : status === 403
      ? 'no-access'
      : status === 503
        ? 'not-set-up'
        : status === 404
          ? 'not-found'
          : 'offline';

export async function callSpartBoard<T>(
  deps: ApiDeps,
  name: string,
  body: unknown,
  interactive = false
): Promise<ApiResult<T>> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await deps.getToken(interactive).catch(() => null);
    if (!token)
      return {
        ok: false,
        why: deps.online?.() === false ? 'offline' : 'signed-out',
      };
    let res: Response;
    try {
      res = await deps.fetch(`${deps.base}/${name}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body ?? {}),
      });
    } catch {
      return { ok: false, why: 'offline' };
    }
    if (res.status === 401 && attempt === 0) {
      await deps.dropToken(token).catch(() => undefined);
      continue;
    }
    if (!res.ok) {
      const { message, needsUpdate } =
        res.status < 500 ? await refusalOf(res) : { needsUpdate: false };
      return {
        ok: false,
        why: needsUpdate ? 'needs-update' : failureFor(res.status),
        ...(message ? { message } : {}),
      };
    }
    try {
      return { ok: true, value: (await res.json()) as T };
    } catch {
      return { ok: false, why: 'offline' };
    }
  }
  return { ok: false, why: 'signed-out' };
}

export const chromeTokens: Pick<ApiDeps, 'getToken' | 'dropToken'> = {
  getToken: async (interactive) => {
    try {
      const result = await chrome.identity.getAuthToken({ interactive });
      return result.token ?? null;
    } catch {
      return null;
    }
  },
  dropToken: (token) => chrome.identity.removeCachedAuthToken({ token }),
};
