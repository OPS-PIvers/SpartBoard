import { httpsCallable, FunctionsError } from 'firebase/functions';
import {
  functions,
  isAuthBypass,
  GOOGLE_OAUTH_SCOPES,
} from '@/config/firebase';
import { logError } from '@/utils/logError';

export interface ExchangeAuthCodeResult {
  accessToken: string;
  expiresIn: number;
  hasRefreshToken: boolean;
}

export interface BackendRefreshResult {
  accessToken: string;
  expiresIn: number;
}

export type AuthCodeOutcome =
  | { kind: 'success'; result: ExchangeAuthCodeResult }
  | { kind: 'cancelled' }
  | { kind: 'error'; reason: string }
  | { kind: 'needs-consent'; cause: string };

export type BackendRefreshOutcome =
  | { status: 'ok'; token: string; expiresIn: number }
  | { status: 'needs-consent'; cause: string }
  | { status: 'error'; message: string };

type RefreshErrorDetails =
  { reason: 'needs-consent'; cause: string } | { reason: 'transient' };

const POPUP_REDIRECT_URI = 'postmessage';

const GIS_LOAD_TIMEOUT_MS = 5_000;
const GIS_LOAD_POLL_MS = 100;

const ensureGis = async (): Promise<typeof google> => {
  if (typeof window === 'undefined') {
    throw new Error('Google Identity Services is unavailable outside browser.');
  }
  if (typeof window.google !== 'undefined') return window.google;
  const deadline = Date.now() + GIS_LOAD_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, GIS_LOAD_POLL_MS));
    if (typeof window.google !== 'undefined') return window.google;
  }
  throw new Error(
    `Google Identity Services script did not load within ${GIS_LOAD_TIMEOUT_MS}ms.`
  );
};

function isFunctionsError(err: unknown): err is FunctionsError {
  return (
    err instanceof Error &&
    typeof (err as Partial<FunctionsError>).code === 'string'
  );
}

function readRefreshErrorDetails(err: unknown): RefreshErrorDetails | null {
  if (!isFunctionsError(err)) return null;
  const details = err.details;
  if (!details || typeof details !== 'object') return null;
  const d = details as Record<string, unknown>;
  if (d.reason === 'needs-consent') {
    const cause = typeof d.cause === 'string' ? d.cause : 'unknown';
    return { reason: 'needs-consent', cause };
  }
  if (d.reason === 'transient') return { reason: 'transient' };
  return null;
}

export const requestAndExchangeAuthCode = async (
  clientId: string,
  hintEmail: string | undefined,
  extraScopes: readonly string[] = []
): Promise<AuthCodeOutcome> => {
  if (isAuthBypass) return { kind: 'cancelled' };

  const requestedScope = Array.from(
    new Set([...GOOGLE_OAUTH_SCOPES, ...extraScopes])
  ).join(' ');

  let gis: typeof google;
  try {
    gis = await ensureGis();
  } catch (err) {
    return {
      kind: 'error',
      reason: err instanceof Error ? err.message : 'gis-load-failed',
    };
  }

  type CodeOutcome =
    | { kind: 'code'; code: string }
    | { kind: 'cancelled' }
    | { kind: 'error'; reason: string };

  const codeOutcome = await new Promise<CodeOutcome>((resolve) => {
    try {
      const codeClient = gis.accounts?.oauth2?.initCodeClient({
        client_id: clientId,
        scope: requestedScope,
        ux_mode: 'popup',
        hint: hintEmail,
        access_type: 'offline',
        prompt: 'consent',
        callback: (response: { code?: string; error?: string }) => {
          if (response.error) {
            resolve({ kind: 'error', reason: response.error });
            return;
          }
          if (!response.code) {
            resolve({ kind: 'cancelled' });
            return;
          }
          resolve({ kind: 'code', code: response.code });
        },
        error_callback: (err: unknown) => {
          const reason =
            (err as { type?: string; message?: string })?.type ??
            (err as { message?: string })?.message ??
            'gis-error-callback';
          resolve({ kind: 'error', reason });
        },
      } as Parameters<typeof gis.accounts.oauth2.initCodeClient>[0] & {
        access_type: string;
        prompt: string;
      });
      if (!codeClient) {
        resolve({ kind: 'error', reason: 'init-code-client-failed' });
        return;
      }
      codeClient.requestCode();
    } catch (err) {
      resolve({
        kind: 'error',
        reason:
          err instanceof Error ? err.message : `gis-init-threw: ${String(err)}`,
      });
    }
  });

  if (codeOutcome.kind === 'cancelled') return { kind: 'cancelled' };
  if (codeOutcome.kind === 'error') return codeOutcome;

  try {
    const callable = httpsCallable<
      { code: string; redirectUri: string },
      ExchangeAuthCodeResult
    >(functions, 'exchangeGoogleAuthCode');
    const result = await callable({
      code: codeOutcome.code,
      redirectUri: POPUP_REDIRECT_URI,
    });
    return { kind: 'success', result: result.data };
  } catch (err) {
    const details = readRefreshErrorDetails(err);
    if (details?.reason === 'needs-consent') {
      return { kind: 'needs-consent', cause: details.cause };
    }
    return {
      kind: 'error',
      reason: err instanceof Error ? err.message : String(err),
    };
  }
};

export const refreshAccessTokenViaBackend =
  async (): Promise<BackendRefreshOutcome> => {
    if (isAuthBypass) return { status: 'error', message: 'auth-bypass' };

    try {
      const callable = httpsCallable<void, BackendRefreshResult>(
        functions,
        'refreshGoogleAccessToken'
      );
      const res = await callable();
      if (!res.data?.accessToken) {
        logError(
          'googleOAuthRefresh.refreshAccessTokenViaBackend',
          new Error('Backend returned 200 with no accessToken field')
        );
        return { status: 'error', message: 'no-token-in-response' };
      }
      return {
        status: 'ok',
        token: res.data.accessToken,
        expiresIn: res.data.expiresIn,
      };
    } catch (err) {
      const details = readRefreshErrorDetails(err);
      if (details?.reason === 'needs-consent') {
        return { status: 'needs-consent', cause: details.cause };
      }
      const message = err instanceof Error ? err.message : String(err);
      logError('googleOAuthRefresh.refreshAccessTokenViaBackend', err);
      return { status: 'error', message };
    }
  };

export const revokeBackendRefreshToken = async (): Promise<void> => {
  if (isAuthBypass) return;
  const callable = httpsCallable<void, { revoked: boolean }>(
    functions,
    'revokeGoogleRefreshToken'
  );
  await callable();
};
