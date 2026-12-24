import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import * as admin from './firebaseAdmin';
import {
  needsKeyUpgrade,
  openRefreshToken,
  RefreshTokenKeyUnavailableError,
  refreshTokenKeyring,
  sealRefreshToken,
  storedKeyVersion,
} from './refreshTokenKeys';
import axios from 'axios';
import { assertViewAsAllowed } from './viewAsGuard';
import { safeErr } from './safeLog';

if (!admin.apps.length) {
  admin.initializeApp();
}

const SPOTIFY_TOKEN_ENDPOINT = 'https://accounts.spotify.com/api/token';
const SPOTIFY_API_TIMEOUT_MS = 10_000;

const REQUIRED_SPOTIFY_SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-modify-playback-state',
  'user-read-playback-state',
  'user-read-recently-played',
  'playlist-read-private',
  'playlist-read-collaborative',
];

const PRIVATE_DOC_PATH = (uid: string) =>
  `users/${uid}/private/spotifyAuth` as const;

const SPOTIFY_OAUTH_CLIENT_ID = defineSecret('SPOTIFY_OAUTH_CLIENT_ID');
const SPOTIFY_OAUTH_CLIENT_SECRET = defineSecret('SPOTIFY_OAUTH_CLIENT_SECRET');
const SPOTIFY_OAUTH_REFRESH_TOKEN_KEY = defineSecret(
  'SPOTIFY_OAUTH_REFRESH_TOKEN_KEY'
);

const SPOTIFY_REFRESH_TOKEN_KEYRING = refreshTokenKeyring(
  { 1: SPOTIFY_OAUTH_REFRESH_TOKEN_KEY },
  1
);

type Ciphertext = string & { readonly __ciphertext: unique symbol };

interface SpotifyTokenResponse {
  access_token?: string;
  expires_in: number;
  refresh_token?: string;
  scope?: string;
  token_type: string;
}

interface SealedSpotifyToken {
  encryptedRefreshToken: Ciphertext;
  keyVersion: number;
}

interface StoredSpotifyAuth extends SealedSpotifyToken {
  updatedAt: number;
  scope: string;
}

function encryptRefreshToken(plaintext: string): SealedSpotifyToken {
  const sealed = sealRefreshToken(SPOTIFY_REFRESH_TOKEN_KEYRING, plaintext);
  return {
    encryptedRefreshToken: sealed.ciphertext as Ciphertext,
    keyVersion: sealed.keyVersion,
  };
}

function decryptRefreshToken(stored: SealedSpotifyToken): string {
  let decrypted: string;
  try {
    decrypted = openRefreshToken(
      SPOTIFY_REFRESH_TOKEN_KEYRING,
      stored.encryptedRefreshToken,
      stored.keyVersion
    );
  } catch (err) {
    if (err instanceof RefreshTokenKeyUnavailableError) throw err;
    console.error('[decryptRefreshToken] decrypt threw', safeErr(err));
    throw new HttpsError(
      'internal',
      'Failed to decrypt stored Spotify refresh token. The encryption key may have rotated.'
    );
  }
  // eslint-disable-next-line no-control-regex
  const hasControlChars = /[\x00-\x08\x0e-\x1f\x7f]/.test(decrypted);
  if (!decrypted || hasControlChars) {
    console.error('[decryptRefreshToken] decrypt returned bad data', {
      empty: !decrypted,
      hasControlChars,
      length: decrypted.length,
    });
    throw new HttpsError(
      'internal',
      'Failed to decrypt stored Spotify refresh token. The encryption key may have rotated.'
    );
  }
  return decrypted;
}

function requireAuthUid(authUid: string | undefined): string {
  if (!authUid) {
    throw new HttpsError(
      'unauthenticated',
      'Must be signed in to manage Spotify OAuth state.'
    );
  }
  return authUid;
}

function parseStoredSpotifyAuth(data: unknown): StoredSpotifyAuth | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (typeof d.encryptedRefreshToken !== 'string') return null;
  if (typeof d.updatedAt !== 'number') return null;
  if (typeof d.scope !== 'string') return null;
  const keyVersion = storedKeyVersion(d.keyVersion);
  if (keyVersion === null) return null;
  return {
    encryptedRefreshToken: d.encryptedRefreshToken as Ciphertext,
    keyVersion,
    updatedAt: d.updatedAt,
    scope: d.scope,
  };
}

type SpotifyRefreshErrorDetails =
  | {
      reason: 'needs-consent';
      cause:
        | 'no-stored-token'
        | 'decrypt-failed'
        | 'invalid-grant'
        | 'partial-consent';
    }
  | { reason: 'transient' };

function needsConsent(
  cause: Extract<
    SpotifyRefreshErrorDetails,
    { reason: 'needs-consent' }
  >['cause'],
  message: string
): HttpsError {
  const details: SpotifyRefreshErrorDetails = {
    reason: 'needs-consent',
    cause,
  };
  return new HttpsError('failed-precondition', message, details);
}

function transientError(message: string): HttpsError {
  const details: SpotifyRefreshErrorDetails = { reason: 'transient' };
  return new HttpsError('internal', message, details);
}

function logWarn(scope: string, err: unknown, extra?: Record<string, unknown>) {
  console.warn(`[spotifyOAuth.${scope}]`, safeErr(err), extra ?? {});
}

function logInfo(scope: string, extra?: Record<string, unknown>) {
  console.info(`[spotifyOAuth.${scope}]`, extra ?? {});
}

function basicAuthHeader(clientId: string, clientSecret: string): string {
  return (
    'Basic ' +
    Buffer.from(`${clientId}:${clientSecret}`, 'utf8').toString('base64')
  );
}

export const exchangeSpotifyAuthCode = onCall(
  {
    secrets: [
      SPOTIFY_OAUTH_CLIENT_ID,
      SPOTIFY_OAUTH_CLIENT_SECRET,
      SPOTIFY_OAUTH_REFRESH_TOKEN_KEY,
    ],
  },
  async (req) => {
    await assertViewAsAllowed(req);
    const uid = requireAuthUid(req.auth?.uid);
    const raw = (req.data ?? {}) as Record<string, unknown>;
    const code = typeof raw.code === 'string' ? raw.code : '';
    const redirectUri =
      typeof raw.redirectUri === 'string' ? raw.redirectUri : '';
    const codeVerifier =
      typeof raw.codeVerifier === 'string' ? raw.codeVerifier : '';
    if (!code) throw new HttpsError('invalid-argument', 'code is required.');
    if (!redirectUri) {
      throw new HttpsError('invalid-argument', 'redirectUri is required.');
    }
    if (!codeVerifier) {
      throw new HttpsError('invalid-argument', 'codeVerifier is required.');
    }

    let tokens: SpotifyTokenResponse;
    try {
      const res = await axios.post<SpotifyTokenResponse>(
        SPOTIFY_TOKEN_ENDPOINT,
        new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
          client_id: SPOTIFY_OAUTH_CLIENT_ID.value(),
          code_verifier: codeVerifier,
        }).toString(),
        {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Authorization: basicAuthHeader(
              SPOTIFY_OAUTH_CLIENT_ID.value(),
              SPOTIFY_OAUTH_CLIENT_SECRET.value()
            ),
          },
          timeout: SPOTIFY_API_TIMEOUT_MS,
        }
      );
      tokens = res.data;
    } catch (err) {
      const spotifyErr = axios.isAxiosError(err)
        ? ((
            err.response?.data as { error?: string; error_description?: string }
          )?.error_description ??
          (err.response?.data as { error?: string })?.error ??
          err.message)
        : err instanceof Error
          ? err.message
          : String(err);
      throw new HttpsError(
        'failed-precondition',
        `Spotify token exchange failed: ${spotifyErr}`
      );
    }

    if (!tokens.access_token) {
      throw new HttpsError(
        'failed-precondition',
        'Spotify did not return an access_token. Re-consent may be required.'
      );
    }

    const grantedScopes = new Set((tokens.scope ?? '').split(' '));
    const missingScopes = REQUIRED_SPOTIFY_SCOPES.filter(
      (s) => !grantedScopes.has(s)
    );
    if (missingScopes.length > 0) {
      throw needsConsent(
        'partial-consent',
        `partial-consent: missing required scopes: ${missingScopes.join(', ')}`
      );
    }

    if (tokens.refresh_token) {
      const stored: StoredSpotifyAuth = {
        ...encryptRefreshToken(tokens.refresh_token),
        updatedAt: Date.now(),
        scope: tokens.scope ?? '',
      };
      await admin.firestore().doc(PRIVATE_DOC_PATH(uid)).set(stored);
    }

    return {
      accessToken: tokens.access_token,
      expiresIn: tokens.expires_in,
      hasRefreshToken: Boolean(tokens.refresh_token),
    };
  }
);

export const refreshSpotifyAccessToken = onCall(
  {
    secrets: [
      SPOTIFY_OAUTH_CLIENT_ID,
      SPOTIFY_OAUTH_CLIENT_SECRET,
      SPOTIFY_OAUTH_REFRESH_TOKEN_KEY,
    ],
  },
  async (req) => {
    await assertViewAsAllowed(req);
    const uid = requireAuthUid(req.auth?.uid);
    const db = admin.firestore();
    const ref = db.doc(PRIVATE_DOC_PATH(uid));
    const snap = await ref.get();
    if (!snap.exists) {
      throw needsConsent(
        'no-stored-token',
        'needs-consent: no refresh token stored for this user.'
      );
    }
    const stored = parseStoredSpotifyAuth(snap.data());
    if (!stored) {
      await ref.delete().catch((delErr) => {
        logWarn('refreshSpotifyAccessToken.deletePoisonDoc', delErr, { uid });
      });
      throw needsConsent(
        'decrypt-failed',
        'needs-consent: stored Spotify refresh token document has an unexpected shape.'
      );
    }

    let refreshToken: string;
    try {
      refreshToken = decryptRefreshToken(stored);
    } catch (err) {
      if (err instanceof RefreshTokenKeyUnavailableError) {
        logWarn('refreshSpotifyAccessToken.keyUnavailable', err, {
          uid,
          keyVersion: stored.keyVersion,
        });
        throw transientError(
          'The key for the stored Spotify grant is not available. Retry later.'
        );
      }
      logWarn('refreshSpotifyAccessToken.decrypt', err, { uid });
      await ref.delete().catch((delErr) => {
        logWarn('refreshSpotifyAccessToken.deletePoisonDoc', delErr, { uid });
      });
      throw needsConsent(
        'decrypt-failed',
        'needs-consent: stored Spotify refresh token could not be decrypted (key may have rotated).'
      );
    }

    try {
      const res = await axios.post<SpotifyTokenResponse>(
        SPOTIFY_TOKEN_ENDPOINT,
        new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: refreshToken,
          client_id: SPOTIFY_OAUTH_CLIENT_ID.value(),
        }).toString(),
        {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Authorization: basicAuthHeader(
              SPOTIFY_OAUTH_CLIENT_ID.value(),
              SPOTIFY_OAUTH_CLIENT_SECRET.value()
            ),
          },
          timeout: SPOTIFY_API_TIMEOUT_MS,
        }
      );
      if (!res.data.access_token) {
        throw transientError('Spotify refresh returned no access_token.');
      }

      if (res.data.refresh_token) {
        const rotated: StoredSpotifyAuth = {
          ...encryptRefreshToken(res.data.refresh_token),
          updatedAt: Date.now(),
          scope: res.data.scope ?? stored.scope,
        };
        const persistDelaysMs = [0, 200, 500];
        let persistErr: unknown = null;
        for (const delay of persistDelaysMs) {
          if (delay) await new Promise((r) => setTimeout(r, delay));
          try {
            await ref.set(rotated, { merge: true });
            persistErr = null;
            break;
          } catch (err) {
            persistErr = err;
          }
        }
        if (persistErr) {
          logWarn(
            'refreshSpotifyAccessToken.persistRotatedExhausted',
            persistErr,
            {
              uid,
            }
          );
          throw transientError(
            'Spotify token rotated but could not be persisted. Try again in a moment.'
          );
        }
      } else if (
        needsKeyUpgrade(SPOTIFY_REFRESH_TOKEN_KEYRING, stored.keyVersion)
      ) {
        await db
          .runTransaction(async (tx) => {
            const upgraded = encryptRefreshToken(refreshToken);
            const fresh = parseStoredSpotifyAuth((await tx.get(ref)).data());
            if (fresh?.encryptedRefreshToken === stored.encryptedRefreshToken)
              tx.update(ref, upgraded);
          })
          .catch((err: unknown) =>
            logWarn('refreshSpotifyAccessToken.upgradeKey', err, { uid })
          );
      }

      return {
        accessToken: res.data.access_token,
        expiresIn: res.data.expires_in,
      };
    } catch (err) {
      if (err instanceof HttpsError) throw err;
      if (axios.isAxiosError(err)) {
        const spotifyErr = (err.response?.data as { error?: string })?.error;
        if (spotifyErr === 'invalid_grant') {
          let anotherTabRotated = false;
          await db
            .runTransaction(async (tx) => {
              const fresh = await tx.get(ref);
              if (!fresh.exists) return;
              const freshStored = parseStoredSpotifyAuth(fresh.data());
              if (!freshStored) {
                tx.delete(ref);
                return;
              }
              if (
                freshStored.encryptedRefreshToken ===
                stored.encryptedRefreshToken
              ) {
                tx.delete(ref);
              } else {
                anotherTabRotated = true;
              }
            })
            .catch((delErr) => {
              logWarn('refreshSpotifyAccessToken.deletePoisonDoc', delErr, {
                uid,
              });
            });

          if (anotherTabRotated) {
            throw transientError(
              'Spotify token refresh raced with another tab. Retry.'
            );
          }
          throw needsConsent(
            'invalid-grant',
            'needs-consent: stored Spotify refresh token was revoked.'
          );
        }
        throw transientError(
          `Spotify refresh failed: ${spotifyErr ?? err.message}`
        );
      }
      throw transientError(
        `Spotify refresh failed: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }
);

export const revokeSpotifyAuth = onCall(async (req) => {
  await assertViewAsAllowed(req);
  const uid = requireAuthUid(req.auth?.uid);
  const ref = admin.firestore().doc(PRIVATE_DOC_PATH(uid));
  const snap = await ref.get();
  if (!snap.exists) {
    return { revoked: false, reason: 'no-stored-token' };
  }
  await ref.delete();
  logInfo('revokeSpotifyAuth.success', { uid });
  return { revoked: true };
});
