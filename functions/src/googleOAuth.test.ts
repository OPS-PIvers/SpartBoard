/* eslint-disable @typescript-eslint/require-await -- mock handlers
   intentionally return Promise-shaped values without awaiting, to match
   the production Promise-returning contract of axios / Firestore APIs. */

import { describe, it, expect, vi, beforeEach } from 'vitest';

interface DocSnap {
  exists: boolean;
  data: () => unknown;
}
const firestoreDocs = new Map<string, unknown>();
const deletedPaths: string[] = [];

const googleSubs = new Map<string, string>();
const googleEmails = new Map<string, string>();

const clearFirestoreState = () => {
  firestoreDocs.clear();
  deletedPaths.length = 0;
  googleSubs.clear();
  googleEmails.clear();
};

vi.mock('./firebaseAdmin', () => {
  return {
    apps: [{ name: '[DEFAULT]' }],
    initializeApp: vi.fn(),
    auth: () => ({
      getUser: async (uid: string) => {
        if (uid === 'missing-user')
          throw Object.assign(new Error('gone'), {
            code: 'auth/user-not-found',
          });
        const sub = googleSubs.get(uid);
        return {
          uid,
          providerData: sub
            ? [
                {
                  providerId: 'google.com',
                  uid: sub,
                  email: googleEmails.get(uid) ?? 'Teacher@orono.k12.mn.us',
                },
              ]
            : [{ providerId: 'password', uid: 'x@orono.k12.mn.us' }],
        };
      },
    }),
    firestore: vi.fn(() => ({
      runTransaction: async <T>(
        fn: (tx: {
          get: (ref: { path: string }) => Promise<DocSnap>;
          delete: (ref: { path: string }) => void;
          update: (ref: { path: string }, data: object) => void;
        }) => Promise<T>
      ): Promise<T> =>
        fn({
          update: (ref, data) => {
            firestoreDocs.set(ref.path, {
              ...(firestoreDocs.get(ref.path) as object),
              ...data,
            });
          },
          get: async (ref) =>
            firestoreDocs.has(ref.path)
              ? { exists: true, data: () => firestoreDocs.get(ref.path) }
              : { exists: false, data: () => undefined },
          delete: (ref) => {
            deletedPaths.push(ref.path);
            firestoreDocs.delete(ref.path);
          },
        }),
      doc: (path: string) => ({
        path,
        get: async (): Promise<DocSnap> => {
          if (firestoreDocs.has(path)) {
            const data = firestoreDocs.get(path);
            return { exists: true, data: () => data };
          }
          return { exists: false, data: () => undefined };
        },
        set: async (data: unknown) => {
          firestoreDocs.set(path, data);
        },
        delete: async () => {
          deletedPaths.push(path);
          firestoreDocs.delete(path);
        },
      }),
    })),
  };
});

vi.mock('firebase-functions/v2/https', () => {
  class HttpsError extends Error {
    code: string;
    details: unknown;
    constructor(code: string, message: string, details?: unknown) {
      super(message);
      this.code = code;
      this.details = details;
      this.name = 'HttpsError';
    }
  }
  return {
    onCall: (_options: unknown, handler: unknown) => handler,
    HttpsError,
  };
});

vi.mock('firebase-functions/params', () => ({
  defineSecret: (name: string) => ({
    name,
    value: () => `secret-${name}`,
  }),
}));

type AxiosHandler = (
  url: string,
  body: string
) => Promise<{ data: unknown }> | { data: unknown };
let axiosHandler: AxiosHandler = () => {
  throw new Error('axios.post not stubbed for this test');
};
const setAxiosHandler = (h: AxiosHandler) => {
  axiosHandler = h;
};
let tokenInfoHandler: AxiosHandler = () => ({ data: { sub: 'g-teacher' } });
const tokenInfoCalls: string[] = [];
const revokeCalls: string[] = [];
let driveAboutHandler: () => Promise<{ data: unknown }> = () =>
  Promise.resolve({
    data: { user: { emailAddress: 'teacher@orono.k12.mn.us' } },
  });
const driveAboutCalls: string[] = [];

class FakeAxiosError extends Error {
  isAxiosError = true;
  response?: { data?: { error?: string } };
  constructor(message: string, responseData?: { error?: string }) {
    super(message);
    this.response = responseData ? { data: responseData } : undefined;
  }
}

let viewAsClaim: Record<string, unknown> | null = null;
let skipRevokeStub = false;
vi.mock('./viewAsGuard', () => ({
  assertViewAsAllowed: () => Promise.resolve(viewAsClaim),
}));

vi.mock('axios', () => ({
  default: {
    get: (
      url: string,
      cfg: { headers: Record<string, string>; params: Record<string, string> }
    ) => {
      if (url !== 'https://www.googleapis.com/drive/v3/about')
        throw new Error(`axios.get not stubbed for ${url}`);
      driveAboutCalls.push(`${cfg.headers.Authorization}|${cfg.params.fields}`);
      return driveAboutHandler();
    },
    post: (url: string, body: string) => {
      if (url === 'https://oauth2.googleapis.com/tokeninfo') {
        tokenInfoCalls.push(body);
        return tokenInfoHandler(url, body);
      }
      if (url === 'https://oauth2.googleapis.com/revoke' && skipRevokeStub) {
        revokeCalls.push(body);
        return Promise.resolve({ data: {} });
      }
      return axiosHandler(url, body);
    },
    isAxiosError: (err: unknown) =>
      err instanceof FakeAxiosError ||
      (err instanceof Error &&
        (err as { isAxiosError?: boolean }).isAxiosError === true),
  },
}));

import { encryptWithPassphrase } from './cryptoHelpers';
import {
  exchangeGoogleAuthCode,
  refreshGoogleAccessToken,
  refreshGoogleAccessTokenForUid,
  revokeGoogleRefreshToken,
} from './googleOAuth';

const PRIVATE_DOC_PATH_FOR = (uid: string) => `users/${uid}/private/googleAuth`;
const TEST_UID = 'teacher-uid-1';
const ALL_SCOPES =
  'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/spreadsheets';

const WRONG_KEY_CIPHERTEXT =
  'U2FsdGVkX1//A7x1s8GLcL/BjJr+goCH3uuG0i8XC4LVzD6TeOdV7UVKEYtWS4O/';

type RawHandler = (req: unknown) => Promise<unknown>;
function callAuthed(
  fn: unknown,
  data: unknown,
  uid: string = TEST_UID
): Promise<unknown> {
  return (fn as RawHandler)({
    auth: { uid, token: { email_verified: true } },
    data,
  });
}

interface ThrownHttpsError extends Error {
  code: string;
  details?: unknown;
}

async function expectThrows(
  fn: () => Promise<unknown>
): Promise<ThrownHttpsError> {
  try {
    await fn();
  } catch (err) {
    return err as ThrownHttpsError;
  }
  throw new Error('Expected function to throw, but it did not.');
}

beforeEach(() => {
  clearFirestoreState();
  googleSubs.set(TEST_UID, 'g-teacher');
  tokenInfoHandler = () => ({ data: { sub: 'g-teacher' } });
  tokenInfoCalls.length = 0;
  revokeCalls.length = 0;
  skipRevokeStub = false;
  driveAboutCalls.length = 0;
  driveAboutHandler = () =>
    Promise.resolve({
      data: { user: { emailAddress: 'teacher@orono.k12.mn.us' } },
    });
  setAxiosHandler(() => {
    throw new Error('axios.post not stubbed for this test');
  });
});

describe('exchangeGoogleAuthCode', () => {
  it('throws unauthenticated when req.auth is missing', async () => {
    const err = await expectThrows(() =>
      (exchangeGoogleAuthCode as unknown as RawHandler)({
        data: { code: 'c', redirectUri: 'r' },
      })
    );
    expect(err.code).toBe('unauthenticated');
  });

  it('throws invalid-argument when code is missing', async () => {
    const err = await expectThrows(() =>
      callAuthed(exchangeGoogleAuthCode, { redirectUri: 'r' })
    );
    expect(err.code).toBe('invalid-argument');
    expect(err.message).toMatch(/code is required/);
  });

  it('throws invalid-argument when redirectUri is missing', async () => {
    const err = await expectThrows(() =>
      callAuthed(exchangeGoogleAuthCode, { code: 'c' })
    );
    expect(err.code).toBe('invalid-argument');
    expect(err.message).toMatch(/redirectUri is required/);
  });

  it('persists encrypted refresh_token and returns the access_token on success', async () => {
    setAxiosHandler(async () => ({
      data: {
        access_token: 'access-1',
        expires_in: 3600,
        refresh_token: 'refresh-1',
        scope: ALL_SCOPES,
        token_type: 'Bearer',
      },
    }));

    const result = (await callAuthed(exchangeGoogleAuthCode, {
      code: 'c',
      redirectUri: 'postmessage',
    })) as { accessToken: string; expiresIn: number; hasRefreshToken: boolean };

    expect(result.accessToken).toBe('access-1');
    expect(result.expiresIn).toBe(3600);
    expect(result.hasRefreshToken).toBe(true);

    const stored = firestoreDocs.get(PRIVATE_DOC_PATH_FOR(TEST_UID)) as {
      encryptedRefreshToken: string;
      scope: string;
      updatedAt: number;
    };
    expect(stored).toBeDefined();
    expect(stored.encryptedRefreshToken).not.toBe('refresh-1');
    expect(stored.scope).toBe(ALL_SCOPES);
    expect(typeof stored.updatedAt).toBe('number');
  });

  it('does NOT overwrite the existing stored doc when Google omits refresh_token', async () => {
    firestoreDocs.set(PRIVATE_DOC_PATH_FOR(TEST_UID), {
      encryptedRefreshToken: 'preexisting-ciphertext',
      updatedAt: 1,
      scope: ALL_SCOPES,
    });

    setAxiosHandler(async () => ({
      data: {
        access_token: 'access-2',
        expires_in: 3600,
        scope: ALL_SCOPES,
        token_type: 'Bearer',
      },
    }));

    const result = (await callAuthed(exchangeGoogleAuthCode, {
      code: 'c',
      redirectUri: 'postmessage',
    })) as { hasRefreshToken: boolean };

    expect(result.hasRefreshToken).toBe(false);
    expect(firestoreDocs.get(PRIVATE_DOC_PATH_FOR(TEST_UID))).toMatchObject({
      encryptedRefreshToken: 'preexisting-ciphertext',
    });
  });

  it('surfaces invalid_grant from Google as failed-precondition with the error string', async () => {
    setAxiosHandler(async () => {
      throw new FakeAxiosError('Request failed', { error: 'invalid_grant' });
    });

    const err = await expectThrows(() =>
      callAuthed(exchangeGoogleAuthCode, {
        code: 'c',
        redirectUri: 'postmessage',
      })
    );
    expect(err.code).toBe('failed-precondition');
    expect(err.message).toMatch(/invalid_grant/);
    expect(firestoreDocs.get(PRIVATE_DOC_PATH_FOR(TEST_UID))).toBeUndefined();
  });

  it('does not misclassify non-axios errors as Google errors', async () => {
    setAxiosHandler(async () => {
      throw new TypeError('cannot read properties of undefined');
    });

    const err = await expectThrows(() =>
      callAuthed(exchangeGoogleAuthCode, {
        code: 'c',
        redirectUri: 'postmessage',
      })
    );
    expect(err.code).toBe('failed-precondition');
    expect(err.message).toMatch(/cannot read properties of undefined/);
    expect(err.message).not.toBe('Google token exchange failed: undefined');
  });

  it('throws failed-precondition when Google returns no access_token', async () => {
    setAxiosHandler(async () => ({
      data: {
        expires_in: 3600,
        scope: ALL_SCOPES,
        token_type: 'Bearer',
        // No access_token field at all.
      },
    }));

    const err = await expectThrows(() =>
      callAuthed(exchangeGoogleAuthCode, {
        code: 'c',
        redirectUri: 'postmessage',
      })
    );
    expect(err.code).toBe('failed-precondition');
    expect(err.message).toMatch(/Google did not return an access_token/);
  });

  it('accepts a drive.file-only grant (Path B: spreadsheets no longer required offline)', async () => {
    setAxiosHandler(async () => ({
      data: {
        access_token: 'access-1',
        expires_in: 3600,
        refresh_token: 'refresh-1',
        scope: 'https://www.googleapis.com/auth/drive.file', // no spreadsheets
        token_type: 'Bearer',
      },
    }));

    const result = (await callAuthed(exchangeGoogleAuthCode, {
      code: 'c',
      redirectUri: 'postmessage',
    })) as { accessToken: string; hasRefreshToken: boolean };

    expect(result.accessToken).toBe('access-1');
    expect(result.hasRefreshToken).toBe(true);
    expect(firestoreDocs.get(PRIVATE_DOC_PATH_FOR(TEST_UID))).toBeDefined();
  });

  it('rejects scope downgrades with needs-consent / partial-consent', async () => {
    setAxiosHandler(async () => ({
      data: {
        access_token: 'access-1',
        expires_in: 3600,
        refresh_token: 'refresh-1',
        scope: 'https://www.googleapis.com/auth/spreadsheets', // missing drive.file
        token_type: 'Bearer',
      },
    }));

    const err = await expectThrows(() =>
      callAuthed(exchangeGoogleAuthCode, {
        code: 'c',
        redirectUri: 'postmessage',
      })
    );
    expect(err.code).toBe('failed-precondition');
    expect((err.details as { reason: string; cause: string }).reason).toBe(
      'needs-consent'
    );
    expect((err.details as { cause: string }).cause).toBe('partial-consent');
    expect(firestoreDocs.get(PRIVATE_DOC_PATH_FOR(TEST_UID))).toBeUndefined();
  });
});

describe('refreshGoogleAccessToken', () => {
  it('returns needs-consent when no token is stored', async () => {
    const err = await expectThrows(() =>
      callAuthed(refreshGoogleAccessToken, {})
    );
    expect(err.code).toBe('failed-precondition');
    expect((err.details as { reason: string; cause: string }).reason).toBe(
      'needs-consent'
    );
    expect((err.details as { cause: string }).cause).toBe('no-stored-token');
  });

  it('deletes the stored doc AND returns needs-consent when decryption fails', async () => {
    firestoreDocs.set(PRIVATE_DOC_PATH_FOR(TEST_UID), {
      encryptedRefreshToken: WRONG_KEY_CIPHERTEXT,
      updatedAt: 1,
      scope: ALL_SCOPES,
    });

    const err = await expectThrows(() =>
      callAuthed(refreshGoogleAccessToken, {})
    );
    expect(err.code).toBe('failed-precondition');
    expect((err.details as { reason: string; cause: string }).reason).toBe(
      'needs-consent'
    );
    expect((err.details as { cause: string }).cause).toBe('decrypt-failed');
    expect(deletedPaths).toContain(PRIVATE_DOC_PATH_FOR(TEST_UID));
  });

  it('deletes the stored doc AND returns needs-consent on Google invalid_grant', async () => {
    setAxiosHandler(async () => ({
      data: {
        access_token: 'access-1',
        expires_in: 3600,
        refresh_token: 'refresh-1',
        scope: ALL_SCOPES,
        token_type: 'Bearer',
      },
    }));
    await callAuthed(exchangeGoogleAuthCode, {
      code: 'c',
      redirectUri: 'postmessage',
    });
    setAxiosHandler(async () => {
      throw new FakeAxiosError('Bad Request', { error: 'invalid_grant' });
    });

    const err = await expectThrows(() =>
      callAuthed(refreshGoogleAccessToken, {})
    );
    expect(err.code).toBe('failed-precondition');
    expect((err.details as { reason: string; cause: string }).reason).toBe(
      'needs-consent'
    );
    expect((err.details as { cause: string }).cause).toBe('invalid-grant');
    expect(deletedPaths).toContain(PRIVATE_DOC_PATH_FOR(TEST_UID));
  });

  it('keeps a token another caller rotated during invalid_grant and returns transient', async () => {
    setAxiosHandler(async () => ({
      data: {
        access_token: 'access-1',
        expires_in: 3600,
        refresh_token: 'refresh-1',
        scope: ALL_SCOPES,
        token_type: 'Bearer',
      },
    }));
    await callAuthed(exchangeGoogleAuthCode, {
      code: 'c',
      redirectUri: 'postmessage',
    });
    const path = PRIVATE_DOC_PATH_FOR(TEST_UID);
    setAxiosHandler(async () => {
      const cur = firestoreDocs.get(path) as Record<string, unknown>;
      firestoreDocs.set(path, { ...cur, encryptedRefreshToken: 'rotated' });
      throw new FakeAxiosError('Bad Request', { error: 'invalid_grant' });
    });

    const err = await expectThrows(() =>
      callAuthed(refreshGoogleAccessToken, {})
    );
    expect(err.code).toBe('internal');
    expect((err.details as { reason: string }).reason).toBe('transient');
    expect(deletedPaths).toEqual([]);
    expect(firestoreDocs.has(path)).toBe(true);
  });

  it('keeps the stored doc on invalid_grant when asked (View as)', async () => {
    setAxiosHandler(async () => ({
      data: {
        access_token: 'access-1',
        expires_in: 3600,
        refresh_token: 'refresh-1',
        scope: ALL_SCOPES,
        token_type: 'Bearer',
      },
    }));
    await callAuthed(exchangeGoogleAuthCode, {
      code: 'c',
      redirectUri: 'postmessage',
    });
    setAxiosHandler(async () => {
      throw new FakeAxiosError('Bad Request', { error: 'invalid_grant' });
    });

    const err = await expectThrows(() =>
      refreshGoogleAccessTokenForUid(TEST_UID, { keepStoredOnFailure: true })
    );
    expect((err.details as { cause: string }).cause).toBe('invalid-grant');
    expect(deletedPaths).toEqual([]);
  });

  it('returns transient for non-invalid_grant axios errors (no doc deletion)', async () => {
    setAxiosHandler(async () => ({
      data: {
        access_token: 'access-1',
        expires_in: 3600,
        refresh_token: 'refresh-1',
        scope: ALL_SCOPES,
        token_type: 'Bearer',
      },
    }));
    await callAuthed(exchangeGoogleAuthCode, {
      code: 'c',
      redirectUri: 'postmessage',
    });
    setAxiosHandler(async () => {
      throw new FakeAxiosError('Server error');
    });

    const err = await expectThrows(() =>
      callAuthed(refreshGoogleAccessToken, {})
    );
    expect(err.code).toBe('internal');
    expect((err.details as { reason: string }).reason).toBe('transient');
    expect(deletedPaths).not.toContain(PRIVATE_DOC_PATH_FOR(TEST_UID));
  });

  it('returns a fresh access_token on success', async () => {
    setAxiosHandler(async () => ({
      data: {
        access_token: 'access-1',
        expires_in: 3600,
        refresh_token: 'refresh-1',
        scope: ALL_SCOPES,
        token_type: 'Bearer',
      },
    }));
    await callAuthed(exchangeGoogleAuthCode, {
      code: 'c',
      redirectUri: 'postmessage',
    });

    setAxiosHandler(async () => ({
      data: {
        access_token: 'fresh-access',
        expires_in: 3600,
        scope: ALL_SCOPES,
        token_type: 'Bearer',
      },
    }));
    const result = (await callAuthed(refreshGoogleAccessToken, {})) as {
      accessToken: string;
      expiresIn: number;
    };
    expect(result.accessToken).toBe('fresh-access');
    expect(result.expiresIn).toBe(3600);
  });

  it('returns transient when Google refresh returns 200 without an access_token', async () => {
    setAxiosHandler(async () => ({
      data: {
        access_token: 'access-1',
        expires_in: 3600,
        refresh_token: 'refresh-1',
        scope: ALL_SCOPES,
        token_type: 'Bearer',
      },
    }));
    await callAuthed(exchangeGoogleAuthCode, {
      code: 'c',
      redirectUri: 'postmessage',
    });

    setAxiosHandler(async () => ({
      data: {
        expires_in: 3600,
        scope: ALL_SCOPES,
        token_type: 'Bearer',
        // No access_token.
      },
    }));
    const err = await expectThrows(() =>
      callAuthed(refreshGoogleAccessToken, {})
    );
    expect(err.code).toBe('internal');
    expect((err.details as { reason: string }).reason).toBe('transient');
  });
});

describe('refreshGoogleAccessTokenForUid down-scoping', () => {
  const DRIVE_FILE = 'https://www.googleapis.com/auth/drive.file';
  async function seed() {
    setAxiosHandler(async () => ({
      data: {
        access_token: 'access-1',
        expires_in: 3600,
        refresh_token: 'refresh-1',
        scope: `${ALL_SCOPES} https://www.googleapis.com/auth/tasks`,
        token_type: 'Bearer',
      },
    }));
    await callAuthed(exchangeGoogleAuthCode, {
      code: 'c',
      redirectUri: 'postmessage',
    });
  }

  it('sends the requested scope to Google', async () => {
    await seed();
    let sent = '';
    setAxiosHandler(async (_url, body) => {
      sent = body;
      return {
        data: { access_token: 'narrow', expires_in: 3600, scope: DRIVE_FILE },
      };
    });
    const res = await refreshGoogleAccessTokenForUid(TEST_UID, {
      scope: DRIVE_FILE,
      exactScope: true,
    });
    expect(res.accessToken).toBe('narrow');
    expect(new URLSearchParams(sent).get('scope')).toBe(DRIVE_FILE);
  });

  it('sends no scope when none is asked for', async () => {
    await seed();
    let sent = '';
    setAxiosHandler(async (_url, body) => {
      sent = body;
      return {
        data: { access_token: 'a', expires_in: 3600, scope: ALL_SCOPES },
      };
    });
    await refreshGoogleAccessTokenForUid(TEST_UID);
    expect(new URLSearchParams(sent).has('scope')).toBe(false);
  });

  it('refuses a wider token than asked for with exactScope', async () => {
    await seed();
    setAxiosHandler(async () => ({
      data: { access_token: 'wide', expires_in: 3600, scope: ALL_SCOPES },
    }));
    const err = await expectThrows(() =>
      refreshGoogleAccessTokenForUid(TEST_UID, {
        scope: DRIVE_FILE,
        exactScope: true,
      })
    );
    expect(err.code).toBe('permission-denied');
    expect(deletedPaths).toEqual([]);
  });

  it('refuses a token with no reported scope under exactScope', async () => {
    await seed();
    setAxiosHandler(async () => ({
      data: { access_token: 'x', expires_in: 3600 },
    }));
    const err = await expectThrows(() =>
      refreshGoogleAccessTokenForUid(TEST_UID, {
        scope: DRIVE_FILE,
        exactScope: true,
      })
    );
    expect(err.code).toBe('permission-denied');
  });

  it('reports needs-consent and keeps the grant when Google rejects the asked scope', async () => {
    await seed();
    setAxiosHandler(async () => {
      throw new FakeAxiosError('Bad Request', { error: 'invalid_scope' });
    });
    const err = await expectThrows(() =>
      refreshGoogleAccessTokenForUid(TEST_UID, { scope: DRIVE_FILE })
    );
    expect((err.details as { reason: string }).reason).toBe('needs-consent');
    expect(deletedPaths).toEqual([]);
  });

  it('down-scopes the callable for a View as token', async () => {
    await seed();
    let sent = '';
    setAxiosHandler(async (_url, body) => {
      sent = body;
      return {
        data: { access_token: 'narrow', expires_in: 3600, scope: DRIVE_FILE },
      };
    });
    viewAsClaim = {
      by: 'boss@x',
      sid: 's1',
      ro: false,
      adminTarget: false,
      exp: Date.now() + 60_000,
    };
    try {
      await callAuthed(refreshGoogleAccessToken, {});
    } finally {
      viewAsClaim = null;
    }
    expect(new URLSearchParams(sent).get('scope')).toBe(DRIVE_FILE);
  });

  it('leaves the callable unscoped for the teacher themselves', async () => {
    await seed();
    let sent = '';
    setAxiosHandler(async (_url, body) => {
      sent = body;
      return {
        data: { access_token: 'a', expires_in: 3600, scope: ALL_SCOPES },
      };
    });
    await callAuthed(refreshGoogleAccessToken, {});
    expect(new URLSearchParams(sent).has('scope')).toBe(false);
  });
});

describe('revokeGoogleRefreshToken', () => {
  it('returns { revoked: false, reason: "no-stored-token" } when nothing is stored', async () => {
    const result = (await callAuthed(revokeGoogleRefreshToken, {})) as {
      revoked: boolean;
      reason?: string;
    };
    expect(result.revoked).toBe(false);
    expect(result.reason).toBe('no-stored-token');
  });

  it('deletes the stored doc and POSTs to Google revoke endpoint on success', async () => {
    setAxiosHandler(async () => ({
      data: {
        access_token: 'access-1',
        expires_in: 3600,
        refresh_token: 'refresh-1',
        scope: ALL_SCOPES,
        token_type: 'Bearer',
      },
    }));
    await callAuthed(exchangeGoogleAuthCode, {
      code: 'c',
      redirectUri: 'postmessage',
    });

    const revokeCalls: string[] = [];
    setAxiosHandler(async (url) => {
      revokeCalls.push(url);
      return { data: {} };
    });

    const result = (await callAuthed(revokeGoogleRefreshToken, {})) as {
      revoked: boolean;
    };
    expect(result.revoked).toBe(true);
    expect(revokeCalls[0]).toMatch(/revoke/);
    expect(deletedPaths).toContain(PRIVATE_DOC_PATH_FOR(TEST_UID));
  });

  it('still deletes the local doc when the Google revoke endpoint errors', async () => {
    setAxiosHandler(async () => ({
      data: {
        access_token: 'access-1',
        expires_in: 3600,
        refresh_token: 'refresh-1',
        scope: ALL_SCOPES,
        token_type: 'Bearer',
      },
    }));
    await callAuthed(exchangeGoogleAuthCode, {
      code: 'c',
      redirectUri: 'postmessage',
    });

    setAxiosHandler(async () => {
      throw new FakeAxiosError('Network failure');
    });
    const result = (await callAuthed(revokeGoogleRefreshToken, {})) as {
      revoked: boolean;
    };
    expect(result.revoked).toBe(true);
    expect(deletedPaths).toContain(PRIVATE_DOC_PATH_FOR(TEST_UID));
  });

  it('deletes the doc and skips the Google call when the stored ciphertext is undecryptable', async () => {
    firestoreDocs.set(PRIVATE_DOC_PATH_FOR(TEST_UID), {
      encryptedRefreshToken: WRONG_KEY_CIPHERTEXT,
      updatedAt: 1,
      scope: ALL_SCOPES,
    });
    let revokeCalled = false;
    setAxiosHandler(async () => {
      revokeCalled = true;
      return { data: {} };
    });

    const result = (await callAuthed(revokeGoogleRefreshToken, {})) as {
      revoked: boolean;
    };
    expect(result.revoked).toBe(true);
    expect(revokeCalled).toBe(false);
    expect(deletedPaths).toContain(PRIVATE_DOC_PATH_FOR(TEST_UID));
  });
});

describe('Google identity binding', () => {
  const GRANT = {
    data: {
      access_token: 'access-1',
      expires_in: 3600,
      refresh_token: 'refresh-1',
      scope: ALL_SCOPES,
      token_type: 'Bearer',
    },
  };
  const exchange = (
    token: Record<string, unknown> = { email_verified: true }
  ) =>
    (exchangeGoogleAuthCode as unknown as RawHandler)({
      auth: { uid: TEST_UID, token },
      data: { code: 'c', redirectUri: 'postmessage' },
    });
  const storedDoc = () =>
    firestoreDocs.get(PRIVATE_DOC_PATH_FOR(TEST_UID)) as
      Record<string, unknown> | undefined;
  async function seedLegacyGrant() {
    setAxiosHandler(async () => GRANT);
    await exchange();
    const legacy = { ...storedDoc() };
    delete legacy.googleSub;
    firestoreDocs.set(PRIVATE_DOC_PATH_FOR(TEST_UID), legacy);
  }

  it('records the Google account id on a stored grant', async () => {
    setAxiosHandler(async () => GRANT);
    await exchange();
    expect(storedDoc()?.googleSub).toBe('g-teacher');
  });

  it('refuses an unverified caller before talking to Google', async () => {
    let called = false;
    setAxiosHandler(async () => {
      called = true;
      return GRANT;
    });
    const err = await expectThrows(() => exchange({ email_verified: false }));
    expect(err.code).toBe('permission-denied');
    expect(called).toBe(false);
    expect(storedDoc()).toBeUndefined();
  });

  it('refuses a caller with no linked Google sign-in', async () => {
    googleSubs.delete(TEST_UID);
    setAxiosHandler(async () => GRANT);
    const err = await expectThrows(() => exchange());
    expect(err.code).toBe('permission-denied');
    expect(storedDoc()).toBeUndefined();
  });

  it('stores nothing and revokes nothing when the code came from another Google account', async () => {
    skipRevokeStub = true;
    tokenInfoHandler = () => ({ data: { sub: 'g-attacker' } });
    setAxiosHandler(async () => GRANT);
    const err = await expectThrows(() => exchange());
    expect(err.code).toBe('permission-denied');
    expect(storedDoc()).toBeUndefined();
    expect(revokeCalls).toHaveLength(0);
  });

  it('falls back to the Drive account email when token info has no account id', async () => {
    tokenInfoHandler = () => ({ data: { scope: 'drive.file' } });
    setAxiosHandler(async () => GRANT);
    await exchange();
    expect(driveAboutCalls).toEqual([
      'Bearer access-1|user(emailAddress,permissionId)',
    ]);
    expect(storedDoc()?.googleEmail).toBe('teacher@orono.k12.mn.us');
    expect(storedDoc()?.googleSub).toBeUndefined();
  });

  it('falls back to Drive when token info fails, and refuses another Drive account', async () => {
    tokenInfoHandler = () => {
      throw new FakeAxiosError('down');
    };
    driveAboutHandler = () =>
      Promise.resolve({
        data: { user: { emailAddress: 'kid@orono.k12.mn.us' } },
      });
    setAxiosHandler(async () => GRANT);
    const err = await expectThrows(() => exchange());
    expect(err.code).toBe('permission-denied');
    expect(storedDoc()).toBeUndefined();
  });

  it('returns a retryable error and stores nothing when no lookup answers', async () => {
    tokenInfoHandler = () => ({ data: {} });
    driveAboutHandler = () => Promise.reject(new FakeAxiosError('down'));
    setAxiosHandler(async () => GRANT);
    const err = await expectThrows(() => exchange());
    expect(err.code).toBe('internal');
    expect((err.details as { reason: string }).reason).toBe('transient');
    expect(storedDoc()).toBeUndefined();
  });

  it('refuses an email-bound grant once the linked Google account changes', async () => {
    tokenInfoHandler = () => ({ data: {} });
    setAxiosHandler(async () => GRANT);
    await exchange();
    expect(storedDoc()?.googleEmail).toBe('teacher@orono.k12.mn.us');
    tokenInfoCalls.length = 0;
    driveAboutCalls.length = 0;
    setAxiosHandler(async () => ({
      data: { access_token: 'fresh', expires_in: 3600, scope: ALL_SCOPES },
    }));
    await expect(refreshGoogleAccessTokenForUid(TEST_UID)).resolves.toEqual({
      accessToken: 'fresh',
      expiresIn: 3600,
    });
    expect(tokenInfoCalls).toHaveLength(0);
    expect(driveAboutCalls).toHaveLength(0);
    googleEmails.set(TEST_UID, 'someone@orono.k12.mn.us');
    const err = await expectThrows(() =>
      refreshGoogleAccessTokenForUid(TEST_UID)
    );
    expect((err.details as { cause: string }).cause).toBe('identity-mismatch');
    expect(JSON.stringify(err)).not.toContain('fresh');
    expect(deletedPaths).toHaveLength(0);
    expect(storedDoc()?.encryptedRefreshToken).toBeDefined();
    expect(storedDoc()?.googleEmail).toBe('teacher@orono.k12.mn.us');
    expect(storedDoc()?.googleSub).toBeUndefined();
  });

  it('binds an email-bound grant to the account id once token info names the signed-in account', async () => {
    tokenInfoHandler = () => ({ data: {} });
    setAxiosHandler(async () => GRANT);
    await exchange();
    googleEmails.set(TEST_UID, 'teacher.alias@orono.k12.mn.us');
    tokenInfoHandler = () => ({ data: { sub: 'g-teacher' } });
    setAxiosHandler(async () => ({
      data: { access_token: 'fresh', expires_in: 3600, scope: ALL_SCOPES },
    }));
    await expect(refreshGoogleAccessTokenForUid(TEST_UID)).resolves.toEqual({
      accessToken: 'fresh',
      expiresIn: 3600,
    });
    expect(storedDoc()?.googleSub).toBe('g-teacher');
    expect(deletedPaths).toHaveLength(0);
    tokenInfoCalls.length = 0;
    await refreshGoogleAccessTokenForUid(TEST_UID);
    expect(tokenInfoCalls).toHaveLength(0);
  });

  it('drops an email-bound grant once token info names another Google account', async () => {
    tokenInfoHandler = () => ({ data: {} });
    setAxiosHandler(async () => GRANT);
    await exchange();
    googleEmails.set(TEST_UID, 'teacher.alias@orono.k12.mn.us');
    tokenInfoHandler = () => ({ data: { sub: 'g-attacker' } });
    setAxiosHandler(async () => ({
      data: { access_token: 'planted', expires_in: 3600, scope: ALL_SCOPES },
    }));
    const err = await expectThrows(() =>
      refreshGoogleAccessTokenForUid(TEST_UID)
    );
    expect((err.details as { cause: string }).cause).toBe('identity-mismatch');
    expect(JSON.stringify(err)).not.toContain('planted');
    expect(storedDoc()).toBeUndefined();
  });

  it('keeps a legacy grant and refuses only this call when no lookup answers', async () => {
    await seedLegacyGrant();
    tokenInfoHandler = () => {
      throw new FakeAxiosError('down');
    };
    driveAboutHandler = () => Promise.reject(new FakeAxiosError('down'));
    setAxiosHandler(async () => ({
      data: { access_token: 'fresh', expires_in: 3600, scope: ALL_SCOPES },
    }));
    const err = await expectThrows(() =>
      refreshGoogleAccessTokenForUid(TEST_UID)
    );
    expect((err.details as { reason: string }).reason).toBe('transient');
    expect(storedDoc()?.encryptedRefreshToken).toBeDefined();
    tokenInfoHandler = () => ({ data: { sub: 'g-teacher' } });
    await expect(refreshGoogleAccessTokenForUid(TEST_UID)).resolves.toEqual({
      accessToken: 'fresh',
      expiresIn: 3600,
    });
    expect(storedDoc()?.googleSub).toBe('g-teacher');
  });

  it('refuses and drops a bound grant for a different Google account without refreshing', async () => {
    setAxiosHandler(async () => GRANT);
    await exchange();
    googleSubs.set(TEST_UID, 'g-someone-else');
    let refreshed = false;
    setAxiosHandler(async () => {
      refreshed = true;
      return GRANT;
    });
    const err = await expectThrows(() =>
      refreshGoogleAccessTokenForUid(TEST_UID)
    );
    expect(err.code).toBe('failed-precondition');
    expect(err.details).toEqual({
      reason: 'needs-consent',
      cause: 'identity-mismatch',
    });
    expect(refreshed).toBe(false);
    expect(storedDoc()).toBeUndefined();
  });

  it('refuses a grant on an account with no Google sign-in', async () => {
    setAxiosHandler(async () => GRANT);
    await exchange();
    googleSubs.delete(TEST_UID);
    const err = await expectThrows(() =>
      callAuthed(refreshGoogleAccessToken, {})
    );
    expect((err.details as { cause: string }).cause).toBe('identity-mismatch');
    expect(storedDoc()).toBeUndefined();
  });

  it('binds a legacy grant that belongs to the account and keeps working', async () => {
    await seedLegacyGrant();
    setAxiosHandler(async () => ({
      data: { access_token: 'fresh', expires_in: 3600, scope: ALL_SCOPES },
    }));
    const res = await refreshGoogleAccessTokenForUid(TEST_UID);
    expect(res.accessToken).toBe('fresh');
    expect(storedDoc()?.googleSub).toBe('g-teacher');
    tokenInfoCalls.length = 0;
    await refreshGoogleAccessTokenForUid(TEST_UID);
    expect(tokenInfoCalls).toHaveLength(0);
  });

  it('never hands out a token from a legacy grant for another Google account', async () => {
    await seedLegacyGrant();
    tokenInfoHandler = () => ({ data: { sub: 'g-attacker' } });
    setAxiosHandler(async () => ({
      data: { access_token: 'planted', expires_in: 3600, scope: ALL_SCOPES },
    }));
    const err = await expectThrows(() =>
      callAuthed(refreshGoogleAccessToken, {})
    );
    expect((err.details as { cause: string }).cause).toBe('identity-mismatch');
    expect(JSON.stringify(err)).not.toContain('planted');
    expect(storedDoc()).toBeUndefined();
  });

  it('keeps a legacy grant when Drive names an alias of the signed-in account', async () => {
    await seedLegacyGrant();
    tokenInfoHandler = () => ({ data: { scope: 'drive.file' } });
    driveAboutHandler = () =>
      Promise.resolve({
        data: { user: { emailAddress: 'teacher.alias@orono.k12.mn.us' } },
      });
    setAxiosHandler(async () => ({
      data: { access_token: 'fresh', expires_in: 3600, scope: ALL_SCOPES },
    }));
    const err = await expectThrows(() =>
      refreshGoogleAccessTokenForUid(TEST_UID)
    );
    expect((err.details as { cause: string }).cause).toBe('identity-mismatch');
    expect(JSON.stringify(err)).not.toContain('fresh');
    expect(deletedPaths).toHaveLength(0);
    expect(storedDoc()?.encryptedRefreshToken).toBeDefined();
    expect(storedDoc()?.googleEmail).toBeUndefined();
    tokenInfoHandler = () => ({ data: { sub: 'g-teacher' } });
    await expect(refreshGoogleAccessTokenForUid(TEST_UID)).resolves.toEqual({
      accessToken: 'fresh',
      expiresIn: 3600,
    });
    expect(storedDoc()?.googleSub).toBe('g-teacher');
  });

  it('regression guard: binds a legacy grant by email whatever the letter case', async () => {
    await seedLegacyGrant();
    tokenInfoHandler = () => ({ data: {} });
    driveAboutHandler = () =>
      Promise.resolve({
        data: { user: { emailAddress: ' TEACHER@Orono.K12.mn.us ' } },
      });
    setAxiosHandler(async () => ({
      data: { access_token: 'fresh', expires_in: 3600, scope: ALL_SCOPES },
    }));
    await expect(refreshGoogleAccessTokenForUid(TEST_UID)).resolves.toEqual({
      accessToken: 'fresh',
      expiresIn: 3600,
    });
    expect(storedDoc()?.googleEmail).toBe('teacher@orono.k12.mn.us');
  });

  it('keeps a legacy grant when the linked Google sign-in has no email', async () => {
    await seedLegacyGrant();
    googleEmails.set(TEST_UID, '');
    tokenInfoHandler = () => ({ data: {} });
    setAxiosHandler(async () => ({
      data: { access_token: 'fresh', expires_in: 3600, scope: ALL_SCOPES },
    }));
    const err = await expectThrows(() =>
      callAuthed(refreshGoogleAccessToken, {})
    );
    expect((err.details as { cause: string }).cause).toBe('identity-mismatch');
    expect(JSON.stringify(err)).not.toContain('fresh');
    expect(deletedPaths).toHaveLength(0);
    expect(storedDoc()?.encryptedRefreshToken).toBeDefined();
  });

  it('keeps an email-bound grant but refuses it when the linked email is empty or an alias', async () => {
    tokenInfoHandler = () => ({ data: {} });
    setAxiosHandler(async () => GRANT);
    await exchange();
    expect(storedDoc()?.googleEmail).toBe('teacher@orono.k12.mn.us');
    setAxiosHandler(async () => ({
      data: { access_token: 'fresh', expires_in: 3600, scope: ALL_SCOPES },
    }));
    googleEmails.set(TEST_UID, '');
    const emptyErr = await expectThrows(() =>
      refreshGoogleAccessTokenForUid(TEST_UID)
    );
    expect((emptyErr.details as { cause: string }).cause).toBe(
      'identity-mismatch'
    );
    googleEmails.set(TEST_UID, 'teacher.alias@orono.k12.mn.us');
    const aliasErr = await expectThrows(() =>
      refreshGoogleAccessTokenForUid(TEST_UID)
    );
    expect((aliasErr.details as { cause: string }).cause).toBe(
      'identity-mismatch'
    );
    expect(JSON.stringify([emptyErr, aliasErr])).not.toContain('fresh');
    expect(deletedPaths).toHaveLength(0);
    expect(storedDoc()?.googleEmail).toBe('teacher@orono.k12.mn.us');
  });

  it('still drops a legacy grant whose token info names another Google account, whatever the emails say', async () => {
    await seedLegacyGrant();
    googleEmails.set(TEST_UID, '');
    tokenInfoHandler = () => ({ data: { sub: 'g-attacker' } });
    setAxiosHandler(async () => ({
      data: { access_token: 'planted', expires_in: 3600, scope: ALL_SCOPES },
    }));
    const err = await expectThrows(() =>
      refreshGoogleAccessTokenForUid(TEST_UID)
    );
    expect((err.details as { cause: string }).cause).toBe('identity-mismatch');
    expect(JSON.stringify(err)).not.toContain('planted');
    expect(storedDoc()).toBeUndefined();
  });

  it('keeps a mismatched grant in place for View as but still refuses it', async () => {
    await seedLegacyGrant();
    tokenInfoHandler = () => ({ data: { sub: 'g-attacker' } });
    setAxiosHandler(async () => ({
      data: { access_token: 'planted', expires_in: 3600, scope: ALL_SCOPES },
    }));
    const err = await expectThrows(() =>
      refreshGoogleAccessTokenForUid(TEST_UID, { keepStoredOnFailure: true })
    );
    expect((err.details as { cause: string }).cause).toBe('identity-mismatch');
    expect(storedDoc()).toBeDefined();
  });
});

describe('refresh token key version', () => {
  const path = PRIVATE_DOC_PATH_FOR(TEST_UID);
  const MINTED = {
    data: { access_token: 'access-v', expires_in: 3600, scope: ALL_SCOPES },
  };

  it('stores the current key version beside a new token', async () => {
    setAxiosHandler(async () => ({
      data: {
        access_token: 'access-1',
        expires_in: 3600,
        refresh_token: 'refresh-1',
        scope: ALL_SCOPES,
        token_type: 'Bearer',
      },
    }));
    await callAuthed(exchangeGoogleAuthCode, {
      code: 'c',
      redirectUri: 'postmessage',
    });
    expect(firestoreDocs.get(path)).toMatchObject({ keyVersion: 1 });
  });

  it('refreshes a token with no version and leaves the stored doc as it was', async () => {
    const legacy = {
      encryptedRefreshToken: encryptWithPassphrase(
        'refresh-legacy',
        'secret-GOOGLE_OAUTH_REFRESH_TOKEN_KEY'
      ),
      updatedAt: 1,
      scope: ALL_SCOPES,
      googleSub: 'g-teacher',
    };
    firestoreDocs.set(path, { ...legacy });
    let sent = '';
    setAxiosHandler(async (_url, body) => {
      sent = body;
      return MINTED;
    });
    const res = (await callAuthed(refreshGoogleAccessToken, {})) as {
      accessToken: string;
    };
    expect(res.accessToken).toBe('access-v');
    expect(new URLSearchParams(sent).get('refresh_token')).toBe(
      'refresh-legacy'
    );
    expect(firestoreDocs.get(path)).toEqual(legacy);
  });

  it('refreshes a version 1 token without rewriting it', async () => {
    const current = {
      encryptedRefreshToken: encryptWithPassphrase(
        'refresh-v1',
        'secret-GOOGLE_OAUTH_REFRESH_TOKEN_KEY'
      ),
      keyVersion: 1,
      updatedAt: 1,
      scope: ALL_SCOPES,
      googleSub: 'g-teacher',
    };
    firestoreDocs.set(path, { ...current });
    setAxiosHandler(async () => MINTED);
    await callAuthed(refreshGoogleAccessToken, {});
    expect(firestoreDocs.get(path)).toEqual(current);
  });

  it('keeps the stored doc and reports transient when the stored version has no key', async () => {
    firestoreDocs.set(path, {
      encryptedRefreshToken: encryptWithPassphrase(
        'refresh-v9',
        'secret-GOOGLE_OAUTH_REFRESH_TOKEN_KEY'
      ),
      keyVersion: 9,
      updatedAt: 1,
      scope: ALL_SCOPES,
      googleSub: 'g-teacher',
    });
    let called = false;
    setAxiosHandler(async () => {
      called = true;
      return MINTED;
    });
    const err = await expectThrows(() =>
      callAuthed(refreshGoogleAccessToken, {})
    );
    expect(err.code).toBe('internal');
    expect((err.details as { reason: string }).reason).toBe('transient');
    expect(called).toBe(false);
    expect(deletedPaths).toEqual([]);
    expect(firestoreDocs.get(path)).toMatchObject({ keyVersion: 9 });
  });

  it('still drops a doc whose key version is malformed', async () => {
    firestoreDocs.set(path, {
      encryptedRefreshToken: encryptWithPassphrase(
        'refresh-bad',
        'secret-GOOGLE_OAUTH_REFRESH_TOKEN_KEY'
      ),
      keyVersion: 'one',
      updatedAt: 1,
      scope: ALL_SCOPES,
      googleSub: 'g-teacher',
    });
    const err = await expectThrows(() =>
      callAuthed(refreshGoogleAccessToken, {})
    );
    expect((err.details as { cause: string }).cause).toBe('decrypt-failed');
    expect(deletedPaths).toContain(path);
  });

  it('revokes a token with no version', async () => {
    skipRevokeStub = true;
    firestoreDocs.set(path, {
      encryptedRefreshToken: encryptWithPassphrase(
        'refresh-legacy',
        'secret-GOOGLE_OAUTH_REFRESH_TOKEN_KEY'
      ),
      updatedAt: 1,
      scope: ALL_SCOPES,
    });
    await callAuthed(revokeGoogleRefreshToken, {});
    expect(new URLSearchParams(revokeCalls[0]).get('token')).toBe(
      'refresh-legacy'
    );
  });
});
