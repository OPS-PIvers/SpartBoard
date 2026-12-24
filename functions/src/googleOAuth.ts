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

const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';
export const GOOGLE_DRIVE_ABOUT_ENDPOINT =
  'https://www.googleapis.com/drive/v3/about';
export const GOOGLE_TOKENINFO_ENDPOINT =
  'https://oauth2.googleapis.com/tokeninfo';

const GOOGLE_API_TIMEOUT_MS = 10_000;

export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const REQUIRED_DRIVE_SCOPES = [DRIVE_FILE_SCOPE];

const PRIVATE_DOC_PATH = (uid: string) =>
  `users/${uid}/private/googleAuth` as const;

export const GOOGLE_OAUTH_CLIENT_ID = defineSecret('GOOGLE_OAUTH_CLIENT_ID');
export const GOOGLE_OAUTH_CLIENT_SECRET = defineSecret(
  'GOOGLE_OAUTH_CLIENT_SECRET'
);
export const GOOGLE_OAUTH_REFRESH_TOKEN_KEY = defineSecret(
  'GOOGLE_OAUTH_REFRESH_TOKEN_KEY'
);

const GOOGLE_REFRESH_TOKEN_KEYRING = refreshTokenKeyring(
  { 1: GOOGLE_OAUTH_REFRESH_TOKEN_KEY },
  1
);

type Ciphertext = string & { readonly __ciphertext: unique symbol };

interface GoogleTokenResponse {
  access_token?: string;
  expires_in: number;
  refresh_token?: string;
  scope: string;
  token_type: string;
}

interface SealedGoogleToken {
  encryptedRefreshToken: Ciphertext;
  keyVersion: number;
}

interface StoredGoogleAuth extends SealedGoogleToken {
  updatedAt: number;
  scope: string;
  googleSub?: string;
  googleEmail?: string;
}

function encryptRefreshToken(plaintext: string): SealedGoogleToken {
  const sealed = sealRefreshToken(GOOGLE_REFRESH_TOKEN_KEYRING, plaintext);
  return {
    encryptedRefreshToken: sealed.ciphertext as Ciphertext,
    keyVersion: sealed.keyVersion,
  };
}

function keyUpgradeFields(
  stored: SealedGoogleToken,
  plaintext: string,
  uid: string
): SealedGoogleToken | null {
  if (!needsKeyUpgrade(GOOGLE_REFRESH_TOKEN_KEYRING, stored.keyVersion))
    return null;
  try {
    return encryptRefreshToken(plaintext);
  } catch (err) {
    logWarn('refreshGoogleAccessToken.upgradeKey', err, { uid });
    return null;
  }
}

function decryptRefreshToken(stored: SealedGoogleToken): string {
  let decrypted: string;
  try {
    decrypted = openRefreshToken(
      GOOGLE_REFRESH_TOKEN_KEYRING,
      stored.encryptedRefreshToken,
      stored.keyVersion
    );
  } catch (err) {
    if (err instanceof RefreshTokenKeyUnavailableError) throw err;
    console.error('[decryptRefreshToken] decrypt threw', safeErr(err));
    throw new HttpsError(
      'internal',
      'Failed to decrypt stored refresh token. The encryption key may have rotated.'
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
      'Failed to decrypt stored refresh token. The encryption key may have rotated.'
    );
  }
  return decrypted;
}

function requireAuthUid(authUid: string | undefined): string {
  if (!authUid) {
    throw new HttpsError(
      'unauthenticated',
      'Must be signed in to manage Google OAuth state.'
    );
  }
  return authUid;
}

function parseStoredGoogleAuth(data: unknown): StoredGoogleAuth | null {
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
    ...(typeof d.googleSub === 'string' && d.googleSub
      ? { googleSub: d.googleSub }
      : {}),
    ...(typeof d.googleEmail === 'string' && d.googleEmail
      ? { googleEmail: d.googleEmail }
      : {}),
  };
}

export interface LinkedGoogleAccount {
  sub: string;
  email: string;
}

export interface IssuerIdentity {
  sub?: string;
  email?: string;
}

export async function linkedGoogleAccount(
  uid: string
): Promise<LinkedGoogleAccount | null> {
  const user = await admin
    .auth()
    .getUser(uid)
    .catch((err: unknown) => {
      if ((err as { code?: unknown })?.code === 'auth/user-not-found')
        return null;
      throw err;
    });
  if (!user) return null;
  const google = user.providerData.find((p) => p.providerId === 'google.com');
  if (!google?.uid) return null;
  const email = (google.email || (user.emailVerified ? (user.email ?? '') : ''))
    .trim()
    .toLowerCase();
  return { sub: google.uid, email };
}

async function tokenInfoSub(accessToken: string): Promise<string | null> {
  const res = await axios.post<{ sub?: unknown }>(
    GOOGLE_TOKENINFO_ENDPOINT,
    new URLSearchParams({ access_token: accessToken }).toString(),
    {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeout: GOOGLE_API_TIMEOUT_MS,
    }
  );
  const sub = res.data?.sub;
  return typeof sub === 'string' && sub ? sub : null;
}

async function driveAccountEmail(accessToken: string): Promise<string> {
  const res = await axios.get<{ user?: { emailAddress?: unknown } }>(
    GOOGLE_DRIVE_ABOUT_ENDPOINT,
    {
      params: { fields: 'user(emailAddress,permissionId)' },
      headers: { Authorization: `Bearer ${accessToken}` },
      timeout: GOOGLE_API_TIMEOUT_MS,
    }
  );
  const email = res.data?.user?.emailAddress;
  if (typeof email !== 'string' || !email.trim())
    throw new Error('Google Drive did not name the signed-in account.');
  return email.trim().toLowerCase();
}

export async function issuerIdentity(
  accessToken: string
): Promise<IssuerIdentity> {
  const sub = await tokenInfoSub(accessToken).catch(() => null);
  if (sub) return { sub };
  return { email: await driveAccountEmail(accessToken) };
}

type IdentityMatch = 'same' | 'different' | 'unconfirmed';

const foldEmail = (email: string | undefined) =>
  (email ?? '').trim().toLowerCase();

function matchGoogleAccount(
  identity: IssuerIdentity,
  linked: LinkedGoogleAccount
): IdentityMatch {
  if (identity.sub) return identity.sub === linked.sub ? 'same' : 'different';
  const email = foldEmail(identity.email);
  const linkedEmail = foldEmail(linked.email);
  if (email && linkedEmail && email === linkedEmail) return 'same';
  return 'unconfirmed';
}

export function sameGoogleAccount(
  issuer: IssuerIdentity,
  linked: LinkedGoogleAccount
): boolean {
  return matchGoogleAccount(issuer, linked) === 'same';
}

function boundIdentityMatch(
  stored: StoredGoogleAuth,
  linked: LinkedGoogleAccount
): IdentityMatch | 'unbound' {
  if (stored.googleSub)
    return matchGoogleAccount({ sub: stored.googleSub }, linked);
  if (stored.googleEmail)
    return matchGoogleAccount({ email: stored.googleEmail }, linked);
  return 'unbound';
}

const identityFields = (issuer: IssuerIdentity) =>
  issuer.sub ? { googleSub: issuer.sub } : { googleEmail: issuer.email };

type RefreshErrorDetails =
  | {
      reason: 'needs-consent';
      cause:
        | 'no-stored-token'
        | 'decrypt-failed'
        | 'invalid-grant'
        | 'partial-consent'
        | 'identity-mismatch';
    }
  | { reason: 'transient' };

function needsConsent(
  cause: Extract<RefreshErrorDetails, { reason: 'needs-consent' }>['cause'],
  message: string
): HttpsError {
  const details: RefreshErrorDetails = { reason: 'needs-consent', cause };
  return new HttpsError('failed-precondition', message, details);
}

function transientError(message: string): HttpsError {
  const details: RefreshErrorDetails = { reason: 'transient' };
  return new HttpsError('internal', message, details);
}

function logWarn(scope: string, err: unknown, extra?: Record<string, unknown>) {
  console.warn(`[googleOAuth.${scope}]`, safeErr(err), extra ?? {});
}

function logInfo(scope: string, extra?: Record<string, unknown>) {
  console.info(`[googleOAuth.${scope}]`, extra ?? {});
}

export const exchangeGoogleAuthCode = onCall(
  {
    secrets: [
      GOOGLE_OAUTH_CLIENT_ID,
      GOOGLE_OAUTH_CLIENT_SECRET,
      GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
    ],
  },
  async (req) => {
    await assertViewAsAllowed(req);
    const uid = requireAuthUid(req.auth?.uid);
    if (req.auth?.token.email_verified !== true)
      throw new HttpsError(
        'permission-denied',
        'Sign in with your school Google account to connect Google Drive.'
      );
    const raw = (req.data ?? {}) as Record<string, unknown>;
    const code = typeof raw.code === 'string' ? raw.code : '';
    const redirectUri =
      typeof raw.redirectUri === 'string' ? raw.redirectUri : '';
    if (!code) {
      throw new HttpsError('invalid-argument', 'code is required.');
    }
    if (!redirectUri) {
      throw new HttpsError('invalid-argument', 'redirectUri is required.');
    }
    const callerGoogle = await linkedGoogleAccount(uid).catch(
      (err: unknown) => {
        logWarn('exchangeGoogleAuthCode.getUser', err, { uid });
        throw transientError('Could not read the account. Retry.');
      }
    );
    if (!callerGoogle)
      throw new HttpsError(
        'permission-denied',
        'Sign in with your school Google account to connect Google Drive.'
      );

    let tokens: GoogleTokenResponse;
    try {
      const res = await axios.post<GoogleTokenResponse>(
        GOOGLE_TOKEN_ENDPOINT,
        new URLSearchParams({
          code,
          client_id: GOOGLE_OAUTH_CLIENT_ID.value(),
          client_secret: GOOGLE_OAUTH_CLIENT_SECRET.value(),
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }).toString(),
        {
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          timeout: GOOGLE_API_TIMEOUT_MS,
        }
      );
      tokens = res.data;
    } catch (err) {
      const googleErr = axios.isAxiosError(err)
        ? ((err.response?.data as { error?: string })?.error ?? err.message)
        : err instanceof Error
          ? err.message
          : String(err);
      throw new HttpsError(
        'failed-precondition',
        `Google token exchange failed: ${googleErr}`
      );
    }

    if (!tokens.access_token) {
      throw new HttpsError(
        'failed-precondition',
        'Google did not return an access_token. Re-consent may be required.'
      );
    }

    const grantedScopes = new Set((tokens.scope ?? '').split(' '));
    const missingScopes = REQUIRED_DRIVE_SCOPES.filter(
      (s) => !grantedScopes.has(s)
    );
    if (missingScopes.length > 0) {
      throw needsConsent(
        'partial-consent',
        `partial-consent: missing required scopes: ${missingScopes.join(', ')}`
      );
    }

    let issuer: IssuerIdentity;
    try {
      issuer = await issuerIdentity(tokens.access_token);
    } catch (err) {
      logWarn('exchangeGoogleAuthCode.identity', err, { uid });
      throw transientError('Could not confirm which Google account answered.');
    }
    if (!sameGoogleAccount(issuer, callerGoogle)) {
      logWarn('exchangeGoogleAuthCode.identityMismatch', null, { uid });
      throw new HttpsError(
        'permission-denied',
        'Choose the same Google account you signed in with.'
      );
    }

    if (tokens.refresh_token) {
      const stored: StoredGoogleAuth = {
        ...encryptRefreshToken(tokens.refresh_token),
        updatedAt: Date.now(),
        scope: tokens.scope ?? '',
        ...identityFields(issuer),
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

export async function refreshGoogleAccessTokenForUid(
  uid: string,
  options: {
    keepStoredOnFailure?: boolean;
    scope?: string;
    exactScope?: boolean;
  } = {}
): Promise<{ accessToken: string; expiresIn: number }> {
  const db = admin.firestore();
  const ref = db.doc(PRIVATE_DOC_PATH(uid));
  const dropStored = async (): Promise<void> => {
    if (options.keepStoredOnFailure) return;
    await ref.delete();
  };
  const dropStoredIfUnchanged = async (
    failedCiphertext: string
  ): Promise<boolean> => {
    if (options.keepStoredOnFailure) return true;
    let rotated = false;
    await db.runTransaction(async (tx) => {
      const fresh = await tx.get(ref);
      if (!fresh.exists) return;
      const freshStored = parseStoredGoogleAuth(fresh.data());
      if (
        !freshStored ||
        freshStored.encryptedRefreshToken === failedCiphertext
      ) {
        tx.delete(ref);
      } else {
        rotated = true;
      }
    });
    return !rotated;
  };
  const snap = await ref.get();
  if (!snap.exists) {
    throw needsConsent(
      'no-stored-token',
      'needs-consent: no refresh token stored for this user.'
    );
  }
  const stored = parseStoredGoogleAuth(snap.data());
  if (!stored) {
    await dropStored().catch((delErr) => {
      logWarn('refreshGoogleAccessToken.deletePoisonDoc', delErr, { uid });
    });
    throw needsConsent(
      'decrypt-failed',
      'needs-consent: stored refresh token document has an unexpected shape.'
    );
  }

  const account = await linkedGoogleAccount(uid).catch((err: unknown) => {
    logWarn('refreshGoogleAccessToken.getUser', err, { uid });
    throw transientError('Could not read the account. Retry.');
  });
  const refuseMismatch = async (match: IdentityMatch): Promise<never> => {
    logWarn('refreshGoogleAccessToken.identityMismatch', null, { uid, match });
    if (match === 'different')
      await dropStoredIfUnchanged(stored.encryptedRefreshToken).catch(
        (delErr: unknown) => {
          logWarn('refreshGoogleAccessToken.deleteMismatch', delErr, { uid });
        }
      );
    throw needsConsent(
      'identity-mismatch',
      match === 'different'
        ? 'needs-consent: the stored grant belongs to a different Google account.'
        : 'needs-consent: could not confirm the stored grant belongs to this Google account.'
    );
  };
  if (!account) return refuseMismatch('different');
  const boundMatch = boundIdentityMatch(stored, account);
  if (boundMatch === 'different') return refuseMismatch(boundMatch);

  let refreshToken: string;
  try {
    refreshToken = decryptRefreshToken(stored);
  } catch (err) {
    if (err instanceof RefreshTokenKeyUnavailableError) {
      logWarn('refreshGoogleAccessToken.keyUnavailable', err, {
        uid,
        keyVersion: stored.keyVersion,
      });
      throw transientError(
        'The key for the stored Google grant is not available. Retry later.'
      );
    }
    logWarn('refreshGoogleAccessToken.decrypt', err, { uid });
    await dropStored().catch((delErr) => {
      logWarn('refreshGoogleAccessToken.deletePoisonDoc', delErr, { uid });
    });
    throw needsConsent(
      'decrypt-failed',
      'needs-consent: stored refresh token could not be decrypted (key may have rotated).'
    );
  }

  let minted: { accessToken: string; expiresIn: number };
  try {
    const res = await axios.post<GoogleTokenResponse>(
      GOOGLE_TOKEN_ENDPOINT,
      new URLSearchParams({
        client_id: GOOGLE_OAUTH_CLIENT_ID.value(),
        client_secret: GOOGLE_OAUTH_CLIENT_SECRET.value(),
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
        ...(options.scope ? { scope: options.scope } : {}),
      }).toString(),
      {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        timeout: GOOGLE_API_TIMEOUT_MS,
      }
    );
    if (!res.data.access_token) {
      throw transientError('Google refresh returned no access_token.');
    }
    if (options.scope && options.exactScope) {
      const wanted = new Set(options.scope.split(' '));
      const got = typeof res.data.scope === 'string' ? res.data.scope : '';
      if (!got || got.split(' ').some((s) => s && !wanted.has(s))) {
        throw new HttpsError(
          'permission-denied',
          'Google issued a token wider than requested.'
        );
      }
    }
    minted = {
      accessToken: res.data.access_token,
      expiresIn: res.data.expires_in,
    };
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    if (axios.isAxiosError(err)) {
      const googleErr = (err.response?.data as { error?: string })?.error;
      if (googleErr === 'invalid_grant') {
        let wasRotated = false;
        await dropStoredIfUnchanged(stored.encryptedRefreshToken)
          .then((dropped) => {
            wasRotated = !dropped;
          })
          .catch((delErr) => {
            logWarn('refreshGoogleAccessToken.deletePoisonDoc', delErr, {
              uid,
            });
          });
        if (wasRotated) {
          throw transientError(
            'Google token refresh raced with another caller. Retry.'
          );
        }
        throw needsConsent(
          'invalid-grant',
          'needs-consent: stored refresh token was revoked.'
        );
      }
      if (googleErr === 'invalid_scope' && options.scope) {
        throw needsConsent(
          'partial-consent',
          'needs-consent: the stored grant lacks the requested scope.'
        );
      }
      throw transientError(
        `Google refresh failed: ${googleErr ?? err.message}`
      );
    }
    throw transientError(
      `Google refresh failed: ${err instanceof Error ? err.message : String(err)}`
    );
  }
  const keyUpgrade = keyUpgradeFields(stored, refreshToken, uid);
  const updateStoredIfUnchanged = (
    fields: Partial<StoredGoogleAuth>,
    scope: string
  ): Promise<void> =>
    db
      .runTransaction(async (tx) => {
        const fresh = parseStoredGoogleAuth((await tx.get(ref)).data());
        if (fresh?.encryptedRefreshToken === stored.encryptedRefreshToken)
          tx.update(ref, fields);
      })
      .catch((err: unknown) => logWarn(scope, err, { uid }));
  if (boundMatch === 'same') {
    if (keyUpgrade)
      await updateStoredIfUnchanged(
        keyUpgrade,
        'refreshGoogleAccessToken.upgradeKey'
      );
    return minted;
  }
  let issuer: IssuerIdentity;
  try {
    issuer = await issuerIdentity(minted.accessToken);
  } catch (err) {
    logWarn('refreshGoogleAccessToken.identity', err, { uid });
    throw transientError('Could not confirm which Google account answered.');
  }
  const issuerMatch = matchGoogleAccount(issuer, account);
  if (issuerMatch !== 'same') return refuseMismatch(issuerMatch);
  await updateStoredIfUnchanged(
    { ...identityFields(issuer), ...keyUpgrade },
    'refreshGoogleAccessToken.bindLegacy'
  );
  return minted;
}

export const refreshGoogleAccessToken = onCall(
  {
    secrets: [
      GOOGLE_OAUTH_CLIENT_ID,
      GOOGLE_OAUTH_CLIENT_SECRET,
      GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
    ],
  },
  async (req) => {
    const claim = await assertViewAsAllowed(req);
    const uid = requireAuthUid(req.auth?.uid);
    return refreshGoogleAccessTokenForUid(
      uid,
      claim
        ? {
            scope: DRIVE_FILE_SCOPE,
            exactScope: true,
            keepStoredOnFailure: true,
          }
        : {}
    );
  }
);

export const revokeGoogleRefreshToken = onCall(
  {
    secrets: [GOOGLE_OAUTH_REFRESH_TOKEN_KEY],
  },
  async (req) => {
    await assertViewAsAllowed(req);
    const uid = requireAuthUid(req.auth?.uid);
    const ref = admin.firestore().doc(PRIVATE_DOC_PATH(uid));
    const snap = await ref.get();
    if (!snap.exists) {
      return { revoked: false, reason: 'no-stored-token' };
    }
    const stored = parseStoredGoogleAuth(snap.data());
    let plaintext: string | null = null;
    if (stored) {
      try {
        plaintext = decryptRefreshToken(stored);
      } catch (err) {
        logWarn('revokeGoogleRefreshToken.decrypt', err, { uid });
        plaintext = null;
      }
    }
    let googleRevoked = false;
    if (plaintext) {
      googleRevoked = await axios
        .post(
          GOOGLE_REVOKE_ENDPOINT,
          new URLSearchParams({ token: plaintext }).toString(),
          {
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            timeout: GOOGLE_API_TIMEOUT_MS,
          }
        )
        .then(() => true)
        .catch((err) => {
          logWarn('revokeGoogleRefreshToken.revokeEndpoint', err, { uid });
          return false;
        });
    }
    await ref.delete();
    logInfo('revokeGoogleRefreshToken.success', {
      uid,
      googleRevoked,
      hadStoredToken: plaintext !== null,
    });
    return { revoked: true };
  }
);
