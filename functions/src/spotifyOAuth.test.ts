import { beforeEach, describe, expect, it, vi } from 'vitest';
import { encryptWithPassphrase } from './cryptoHelpers';

const firestoreDocs = new Map<string, Record<string, unknown>>();
const deletedPaths: string[] = [];

const snapOf = (path: string) => ({
  exists: firestoreDocs.has(path),
  data: () => firestoreDocs.get(path),
});

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: () => ({
    runTransaction: async <T>(
      fn: (tx: {
        get: (ref: { path: string }) => Promise<ReturnType<typeof snapOf>>;
        update: (ref: { path: string }, data: object) => void;
        delete: (ref: { path: string }) => void;
      }) => Promise<T>
    ): Promise<T> =>
      fn({
        get: (ref) => Promise.resolve(snapOf(ref.path)),
        update: (ref, data) => {
          firestoreDocs.set(ref.path, {
            ...firestoreDocs.get(ref.path),
            ...data,
          });
        },
        delete: (ref) => {
          deletedPaths.push(ref.path);
          firestoreDocs.delete(ref.path);
        },
      }),
    doc: (path: string) => ({
      path,
      get: () => Promise.resolve(snapOf(path)),
      set: (data: Record<string, unknown>, opts?: { merge?: boolean }) => {
        firestoreDocs.set(
          path,
          opts?.merge ? { ...firestoreDocs.get(path), ...data } : data
        );
        return Promise.resolve();
      },
      delete: () => {
        deletedPaths.push(path);
        firestoreDocs.delete(path);
        return Promise.resolve();
      },
    }),
  }),
}));

vi.mock('firebase-functions/v2/https', () => {
  class HttpsError extends Error {
    constructor(
      public code: string,
      message: string,
      public details?: unknown
    ) {
      super(message);
    }
  }
  return {
    onCall: (optionsOrHandler: unknown, handler?: unknown) =>
      handler ?? optionsOrHandler,
    HttpsError,
  };
});

vi.mock('firebase-functions/params', () => ({
  defineSecret: (name: string) => ({ name, value: () => `secret-${name}` }),
}));

vi.mock('./viewAsGuard', () => ({
  assertViewAsAllowed: () => Promise.resolve(null),
}));

let tokenResponse: () => Promise<{ data: unknown }> = () =>
  Promise.reject(new Error('axios.post not stubbed'));
const sentBodies: string[] = [];

vi.mock('axios', () => ({
  default: {
    post: (_url: string, body: string) => {
      sentBodies.push(body);
      return tokenResponse();
    },
    isAxiosError: () => false,
  },
}));

import {
  exchangeSpotifyAuthCode,
  refreshSpotifyAccessToken,
} from './spotifyOAuth';

const UID = 'teacher-uid-1';
const PATH = `users/${UID}/private/spotifyAuth`;
const KEY = 'secret-SPOTIFY_OAUTH_REFRESH_TOKEN_KEY';
const SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-modify-playback-state',
  'user-read-playback-state',
  'user-read-recently-played',
  'playlist-read-private',
  'playlist-read-collaborative',
].join(' ');

type Handler = (req: unknown) => Promise<unknown>;
const call = (fn: unknown, data: unknown = {}) =>
  (fn as Handler)({ auth: { uid: UID }, data });

async function expectThrows(
  fn: () => Promise<unknown>
): Promise<{ code: string; details?: { cause?: string } }> {
  try {
    await fn();
  } catch (err) {
    return err as { code: string; details?: { cause?: string } };
  }
  throw new Error('Expected a throw');
}

beforeEach(() => {
  firestoreDocs.clear();
  deletedPaths.length = 0;
  sentBodies.length = 0;
});

describe('Spotify refresh token key version', () => {
  it('stores the current key version beside a new token', async () => {
    tokenResponse = () =>
      Promise.resolve({
        data: {
          access_token: 'a',
          expires_in: 3600,
          refresh_token: 'r',
          scope: SCOPES,
          token_type: 'Bearer',
        },
      });
    await call(exchangeSpotifyAuthCode, {
      code: 'c',
      redirectUri: 'u',
      codeVerifier: 'v',
    });
    expect(firestoreDocs.get(PATH)).toMatchObject({ keyVersion: 1 });
  });

  it('refreshes a token with no version and leaves the stored doc as it was', async () => {
    const legacy = {
      encryptedRefreshToken: encryptWithPassphrase('refresh-legacy', KEY),
      updatedAt: 1,
      scope: SCOPES,
    };
    firestoreDocs.set(PATH, { ...legacy });
    tokenResponse = () =>
      Promise.resolve({ data: { access_token: 'a2', expires_in: 3600 } });
    const res = (await call(refreshSpotifyAccessToken)) as {
      accessToken: string;
    };
    expect(res.accessToken).toBe('a2');
    expect(new URLSearchParams(sentBodies[0]).get('refresh_token')).toBe(
      'refresh-legacy'
    );
    expect(firestoreDocs.get(PATH)).toEqual(legacy);
  });

  it('stores the current key version when Spotify rotates the token', async () => {
    firestoreDocs.set(PATH, {
      encryptedRefreshToken: encryptWithPassphrase('refresh-legacy', KEY),
      updatedAt: 1,
      scope: SCOPES,
    });
    tokenResponse = () =>
      Promise.resolve({
        data: { access_token: 'a3', expires_in: 3600, refresh_token: 'next' },
      });
    await call(refreshSpotifyAccessToken);
    expect(firestoreDocs.get(PATH)).toMatchObject({ keyVersion: 1 });
  });

  it('keeps the stored doc and reports transient when the stored version has no key', async () => {
    firestoreDocs.set(PATH, {
      encryptedRefreshToken: encryptWithPassphrase('refresh-v9', KEY),
      keyVersion: 9,
      updatedAt: 1,
      scope: SCOPES,
    });
    const err = await expectThrows(() => call(refreshSpotifyAccessToken));
    expect(err.code).toBe('internal');
    expect(err.details).toEqual({ reason: 'transient' });
    expect(sentBodies).toEqual([]);
    expect(deletedPaths).toEqual([]);
    expect(firestoreDocs.get(PATH)).toMatchObject({ keyVersion: 9 });
  });

  it('still drops a doc whose key version is malformed', async () => {
    firestoreDocs.set(PATH, {
      encryptedRefreshToken: encryptWithPassphrase('refresh-bad', KEY),
      keyVersion: 0,
      updatedAt: 1,
      scope: SCOPES,
    });
    const err = await expectThrows(() => call(refreshSpotifyAccessToken));
    expect(err.details?.cause).toBe('decrypt-failed');
    expect(deletedPaths).toContain(PATH);
  });
});
