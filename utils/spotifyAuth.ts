import { httpsCallable, FunctionsError } from 'firebase/functions';
import { functions, isAuthBypass } from '@/config/firebase';
import { logError } from '@/utils/logError';

export const SPOTIFY_SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-modify-playback-state',
  'user-read-playback-state',
  'user-read-recently-played',
  'playlist-read-private',
  'playlist-read-collaborative',
] as const;

export const SPOTIFY_AUTHORIZE_ENDPOINT =
  'https://accounts.spotify.com/authorize';

export function getSpotifyRedirectUri(): string {
  return `${window.location.origin}/spotify-callback`;
}

function getClientId(): string {
  const id = import.meta.env.VITE_SPOTIFY_CLIENT_ID as string | undefined;
  if (!id) {
    throw new Error(
      'VITE_SPOTIFY_CLIENT_ID is not configured. Add it to .env.local and register a Spotify app at https://developer.spotify.com/dashboard.'
    );
  }
  return id;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let str = '';
  for (const b of bytes) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomVerifier(): string {
  const bytes = new Uint8Array(64);
  window.crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

async function s256Challenge(verifier: string): Promise<string> {
  const data = new TextEncoder().encode(verifier);
  const digest = await window.crypto.subtle.digest('SHA-256', data);
  return base64UrlEncode(new Uint8Array(digest));
}

export interface SpotifyCallbackMessage {
  source: 'spartboard-spotify-callback';
  code?: string;
  state?: string;
  error?: string;
}

function openCenteredPopup(url: string, name: string): Window | null {
  const w = 480;
  const h = 760;
  const left = window.screenX + (window.outerWidth - w) / 2;
  const top = window.screenY + (window.outerHeight - h) / 2;
  return window.open(
    url,
    name,
    `width=${w},height=${h},left=${Math.max(0, left)},top=${Math.max(0, top)},popup=yes`
  );
}

interface ConnectResult {
  accessToken: string;
  expiresIn: number;
}

export type ConnectOutcome =
  | { kind: 'success'; result: ConnectResult }
  | { kind: 'cancelled' }
  | { kind: 'error'; reason: string }
  | { kind: 'needs-consent'; cause: string };

interface SpotifyRefreshErrorDetails {
  reason?: 'needs-consent' | 'transient';
  cause?: string;
}

function detailsFrom(err: unknown): SpotifyRefreshErrorDetails | null {
  if (err instanceof FunctionsError) {
    const d = err.details;
    if (d && typeof d === 'object') return d;
  }
  return null;
}

export type PopupOutcome =
  | { kind: 'success'; code: string; codeVerifier: string; redirectUri: string }
  | { kind: 'cancelled' }
  | { kind: 'error'; reason: string };

export async function runSpotifyAuthPopup(): Promise<PopupOutcome> {
  if (isAuthBypass) {
    return { kind: 'error', reason: 'auth-bypass-mode' };
  }
  let clientId: string;
  try {
    clientId = getClientId();
  } catch (err) {
    return {
      kind: 'error',
      reason: err instanceof Error ? err.message : String(err),
    };
  }

  const redirectUri = getSpotifyRedirectUri();
  const codeVerifier = randomVerifier();
  const codeChallenge = await s256Challenge(codeVerifier);
  const state = randomVerifier();

  const authUrl = new URL(SPOTIFY_AUTHORIZE_ENDPOINT);
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('scope', SPOTIFY_SCOPES.join(' '));
  authUrl.searchParams.set('code_challenge_method', 'S256');
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('show_dialog', 'true');

  const popup = openCenteredPopup(authUrl.toString(), 'spotify-auth');
  if (!popup) {
    return { kind: 'error', reason: 'popup-blocked' };
  }

  const codeOrError = await new Promise<
    { code: string } | { error: string } | { cancelled: true }
  >((resolve) => {
    const expectedOrigin = window.location.origin;
    let resolved = false;

    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      window.clearInterval(closedCheck);
    };

    const onMessage = (evt: MessageEvent) => {
      if (evt.origin !== expectedOrigin) return;
      const data = evt.data as SpotifyCallbackMessage | undefined;
      if (!data || data.source !== 'spartboard-spotify-callback') return;
      if (data.state !== state) {
        return;
      }
      resolved = true;
      cleanup();
      try {
        popup.close();
      } catch {
        /* popup may already be closed */
      }
      if (data.error) {
        resolve({ error: data.error });
      } else if (data.code) {
        resolve({ code: data.code });
      } else {
        resolve({ error: 'callback-missing-code' });
      }
    };

    window.addEventListener('message', onMessage);

    const closedCheck = window.setInterval(() => {
      if (resolved) return;
      if (popup.closed) {
        cleanup();
        resolve({ cancelled: true });
      }
    }, 500);
  });

  if ('cancelled' in codeOrError) return { kind: 'cancelled' };
  if ('error' in codeOrError) {
    if (codeOrError.error === 'access_denied') return { kind: 'cancelled' };
    return { kind: 'error', reason: codeOrError.error };
  }
  return {
    kind: 'success',
    code: codeOrError.code,
    codeVerifier,
    redirectUri,
  };
}

export async function exchangeSpotifyCode(args: {
  code: string;
  codeVerifier: string;
  redirectUri: string;
}): Promise<ConnectOutcome> {
  try {
    const exchange = httpsCallable<
      { code: string; redirectUri: string; codeVerifier: string },
      { accessToken: string; expiresIn: number; hasRefreshToken: boolean }
    >(functions, 'exchangeSpotifyAuthCode');
    const res = await exchange(args);
    return {
      kind: 'success',
      result: {
        accessToken: res.data.accessToken,
        expiresIn: res.data.expiresIn,
      },
    };
  } catch (err) {
    logError('spotifyAuth.exchange', err);
    const d = detailsFrom(err);
    if (d?.reason === 'needs-consent') {
      return { kind: 'needs-consent', cause: d.cause ?? 'unknown' };
    }
    const message =
      err instanceof FunctionsError
        ? err.message
        : err instanceof Error
          ? err.message
          : String(err);
    return { kind: 'error', reason: message };
  }
}

/**
 * @deprecated Prefer {@link runSpotifyAuthPopup} + {@link exchangeSpotifyCode}
 * with a uid-stability check between them. Kept only for callers that don't
 * need uid-switch protection.
 */
export async function connectSpotify(): Promise<ConnectOutcome> {
  const popup = await runSpotifyAuthPopup();
  if (popup.kind !== 'success') return popup;
  return exchangeSpotifyCode({
    code: popup.code,
    codeVerifier: popup.codeVerifier,
    redirectUri: popup.redirectUri,
  });
}

interface CachedToken {
  token: string;
  expiresAt: number;
}

let cached: CachedToken | null = null;
let inflightRefresh: Promise<AccessTokenResult> | null = null;
let cacheGeneration = 0;

export function cacheAccessToken(token: string, expiresIn: number): void {
  cached = { token, expiresAt: Date.now() + expiresIn * 1000 };
}

export function clearAccessTokenCache(): void {
  cached = null;
  inflightRefresh = null;
  cacheGeneration += 1;
}

export type AccessTokenResult =
  | { status: 'ok'; token: string }
  | { status: 'needs-consent' }
  | { status: 'transient'; message: string }
  | {
      status: 'no-cache-bump';
    };

export async function getValidAccessToken(): Promise<AccessTokenResult> {
  if (isAuthBypass) return { status: 'needs-consent' };
  if (cached && cached.expiresAt - 60_000 > Date.now()) {
    return { status: 'ok', token: cached.token };
  }
  if (inflightRefresh) return inflightRefresh;

  const generationAtStart = cacheGeneration;
  inflightRefresh = (async (): Promise<AccessTokenResult> => {
    try {
      const refresh = httpsCallable<
        Record<string, never>,
        { accessToken: string; expiresIn: number }
      >(functions, 'refreshSpotifyAccessToken');
      const res = await refresh({});
      if (cacheGeneration !== generationAtStart) {
        return { status: 'no-cache-bump' };
      }
      cacheAccessToken(res.data.accessToken, res.data.expiresIn);
      return { status: 'ok', token: res.data.accessToken };
    } catch (err) {
      logError('spotifyAuth.refresh', err);
      const d = detailsFrom(err);
      if (d?.reason === 'needs-consent') {
        if (cacheGeneration === generationAtStart) cached = null;
        return { status: 'needs-consent' };
      }
      const message =
        err instanceof FunctionsError
          ? err.message
          : err instanceof Error
            ? err.message
            : String(err);
      return { status: 'transient', message };
    } finally {
      if (cacheGeneration === generationAtStart) {
        inflightRefresh = null;
      }
    }
  })();
  return inflightRefresh;
}

export async function getValidAccessTokenOrNull(): Promise<string | null> {
  const result = await getValidAccessToken();
  return result.status === 'ok' ? result.token : null;
}

export type DisconnectOutcome = { ok: true } | { ok: false; message: string };

export async function disconnectSpotify(): Promise<DisconnectOutcome> {
  clearAccessTokenCache();
  if (isAuthBypass) return { ok: true };
  try {
    const revoke = httpsCallable<Record<string, never>, { revoked: boolean }>(
      functions,
      'revokeSpotifyAuth'
    );
    await revoke({});
    return { ok: true };
  } catch (err) {
    logError('spotifyAuth.revoke', err);
    const message =
      err instanceof FunctionsError
        ? err.message
        : err instanceof Error
          ? err.message
          : String(err);
    return {
      ok: false,
      message: `Spotify disconnect didn't reach the server: ${message}. Your local session is cleared, but the stored connection may need to be removed at spotify.com/account/apps.`,
    };
  }
}

export function prettifyConnectErrorReason(reason: string): string {
  switch (reason) {
    case 'popup-blocked':
      return 'Your browser blocked the Spotify sign-in popup. Allow popups for this site and try again.';
    case 'auth-bypass-mode':
      return 'Spotify cannot be connected in auth-bypass mode.';
    case 'callback-missing-code':
      return 'Spotify did not return an authorization code. Try again.';
    case 'access_denied':
      return 'Spotify access was denied. Try connecting again and approve the requested permissions.';
    default:
      return reason;
  }
}

export interface SpotifyUserProfile {
  id: string;
  email?: string;
  displayName?: string;
  isPremium: boolean;
}

export async function fetchSpotifyProfile(
  accessToken: string
): Promise<SpotifyUserProfile> {
  const res = await fetch('https://api.spotify.com/v1/me', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    let detail = '';
    try {
      const body = (await res.json()) as {
        error?: { message?: string; status?: number };
      };
      if (body.error?.message) detail = `: ${body.error.message}`;
    } catch {
      try {
        const text = await res.text();
        if (text) detail = `: ${text.slice(0, 200)}`;
      } catch {
        /* nothing useful to surface */
      }
    }
    throw new Error(`Spotify /me returned ${res.status}${detail}`);
  }
  const data = (await res.json()) as {
    id: string;
    email?: string;
    display_name?: string;
    product?: string;
  };
  return {
    id: data.id,
    email: data.email,
    displayName: data.display_name,
    isPremium: data.product === 'premium',
  };
}

export type SpotifyResourceType = 'track' | 'album' | 'playlist' | 'artist';

export class SpotifyScopeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SpotifyScopeError';
    Object.setPrototypeOf(this, SpotifyScopeError.prototype);
  }
}

export interface SpotifyPlaylist {
  id: string;
  name: string;
  uri: string;
  owner: string;
  imageUrl?: string;
}

export interface SpotifyTrack {
  id: string;
  name: string;
  uri: string;
  artist: string;
  imageUrl?: string;
}

export interface SpotifySearchResult {
  type: SpotifyResourceType;
  uri: string;
  id: string;
  name: string;
  subtitle: string;
  imageUrl?: string;
}

export function spotifyOpenUrlFromInput(input: string): string | null {
  const parsed = parseSpotifyResource(input);
  if (!parsed) return null;
  return `https://open.spotify.com/${parsed.type}/${parsed.id}`;
}

export function parseSpotifyResource(
  input: string
): { type: SpotifyResourceType; id: string; uri: string } | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('spotify:')) {
    const parts = trimmed.split(':');
    if (parts.length >= 3) {
      const type = parts[1];
      const id = parts[2];
      if (
        (type === 'track' ||
          type === 'album' ||
          type === 'playlist' ||
          type === 'artist') &&
        /^[A-Za-z0-9]+$/.test(id)
      ) {
        return { type, id, uri: `spotify:${type}:${id}` };
      }
    }
    return null;
  }

  try {
    const url = new URL(trimmed);
    if (
      url.protocol !== 'https:' ||
      (url.hostname !== 'open.spotify.com' &&
        !url.hostname.endsWith('.spotify.com'))
    ) {
      return null;
    }
    const segments = url.pathname.split('/').filter(Boolean);
    const typeIdx = segments.findIndex((s) =>
      ['track', 'album', 'playlist', 'artist'].includes(s)
    );
    if (typeIdx < 0 || typeIdx + 1 >= segments.length) return null;
    const type = segments[typeIdx] as SpotifyResourceType;
    const id = segments[typeIdx + 1];
    if (!/^[A-Za-z0-9]+$/.test(id)) return null;
    return { type, id, uri: `spotify:${type}:${id}` };
  } catch {
    return null;
  }
}

interface SpotifySearchApiResponse {
  tracks?: {
    items: Array<{
      id: string;
      name: string;
      uri: string;
      artists: Array<{ name: string }>;
      album?: { images?: Array<{ url: string }> };
    } | null>;
  };
  albums?: {
    items: Array<{
      id: string;
      name: string;
      uri: string;
      artists: Array<{ name: string }>;
      images?: Array<{ url: string }>;
    } | null>;
  };
  playlists?: {
    items: Array<{
      id: string;
      name: string;
      uri: string;
      owner?: { display_name?: string };
      images?: Array<{ url: string }>;
    } | null>;
  };
}

export async function searchSpotify(
  accessToken: string,
  query: string,
  signal?: AbortSignal
): Promise<SpotifySearchResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const url = new URL('https://api.spotify.com/v1/search');
  url.searchParams.set('q', trimmed);
  url.searchParams.set('type', 'track,album,playlist');
  url.searchParams.set('limit', '6');
  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal,
  });
  if (!res.ok) {
    throw new Error(`Spotify search returned ${res.status}`);
  }
  const data = (await res.json()) as SpotifySearchApiResponse;
  const out: SpotifySearchResult[] = [];
  for (const t of data.tracks?.items ?? []) {
    if (!t) continue;
    out.push({
      type: 'track',
      uri: t.uri,
      id: t.id,
      name: t.name,
      subtitle: t.artists.map((a) => a.name).join(', '),
      imageUrl: t.album?.images?.[0]?.url,
    });
  }
  for (const a of data.albums?.items ?? []) {
    if (!a) continue;
    out.push({
      type: 'album',
      uri: a.uri,
      id: a.id,
      name: a.name,
      subtitle: `Album · ${a.artists.map((x) => x.name).join(', ')}`,
      imageUrl: a.images?.[0]?.url,
    });
  }
  for (const p of data.playlists?.items ?? []) {
    if (!p) continue;
    out.push({
      type: 'playlist',
      uri: p.uri,
      id: p.id,
      name: p.name,
      subtitle: `Playlist · ${p.owner?.display_name ?? 'Spotify'}`,
      imageUrl: p.images?.[0]?.url,
    });
  }
  return out;
}

interface SpotifyPlaylistsApiResponse {
  items: Array<{
    id: string;
    name: string;
    uri: string;
    owner?: { display_name?: string };
    images?: Array<{ url: string }>;
  } | null>;
}

export async function fetchUserPlaylists(
  accessToken: string,
  signal?: AbortSignal
): Promise<SpotifyPlaylist[]> {
  const url = new URL('https://api.spotify.com/v1/me/playlists');
  url.searchParams.set('limit', '50');
  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal,
  });
  if (!res.ok) {
    if (res.status === 403) {
      let body = '';
      try {
        body = (await res.text()).toLowerCase();
      } catch {
        // ignore — body read failed, fall through to generic 403
      }
      if (body.includes('scope')) {
        throw new SpotifyScopeError('Spotify playlists: insufficient scope');
      }
    }
    throw new Error(`Spotify playlists returned ${res.status}`);
  }
  const data = (await res.json()) as SpotifyPlaylistsApiResponse;
  const out: SpotifyPlaylist[] = [];
  for (const p of data.items ?? []) {
    if (!p) continue;
    out.push({
      id: p.id,
      name: p.name,
      uri: p.uri,
      owner: p.owner?.display_name ?? 'Spotify',
      imageUrl: p.images?.[0]?.url,
    });
  }
  return out;
}

interface SpotifyRecentlyPlayedApiResponse {
  items: Array<{
    track: {
      id: string;
      name: string;
      uri: string;
      artists: Array<{ name: string }>;
      album?: { images?: Array<{ url: string }> };
    } | null;
  } | null>;
}

export async function fetchRecentlyPlayed(
  accessToken: string,
  signal?: AbortSignal
): Promise<SpotifyTrack[]> {
  const url = new URL('https://api.spotify.com/v1/me/player/recently-played');
  url.searchParams.set('limit', '20');
  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal,
  });
  if (!res.ok) {
    if (res.status === 403) {
      let body = '';
      try {
        body = (await res.text()).toLowerCase();
      } catch {
        // ignore
      }
      if (body.includes('scope')) {
        throw new SpotifyScopeError(
          'Spotify recently-played: insufficient scope'
        );
      }
    }
    throw new Error(`Spotify recently-played returned ${res.status}`);
  }
  const data = (await res.json()) as SpotifyRecentlyPlayedApiResponse;
  const out: SpotifyTrack[] = [];
  const seen = new Set<string>();
  for (const item of data.items ?? []) {
    if (!item) continue;
    const t = item.track;
    if (!t) continue;
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    out.push({
      id: t.id,
      name: t.name,
      uri: t.uri,
      artist: t.artists.map((a) => a.name).join(', '),
      imageUrl: t.album?.images?.[0]?.url,
    });
  }
  return out;
}

async function transferPlaybackToDevice(
  accessToken: string,
  deviceId: string
): Promise<void> {
  const res = await fetch('https://api.spotify.com/v1/me/player', {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ device_ids: [deviceId], play: false }),
  });
  if (res.status === 403) {
    throw new Error('spotify-premium-required');
  }
  // Any other non-2xx: let the caller's retry of the original endpoint
  // surface the real error. res.ok already covers 200-299 (including 204).
}

export async function fetchSpotifyDevices(
  accessToken: string
): Promise<Array<{ id: string; name: string }>> {
  let res: Response;
  try {
    res = await fetch('https://api.spotify.com/v1/me/player/devices', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  } catch {
    return [];
  }
  if (!res.ok) return [];
  try {
    const body = (await res.json()) as {
      devices?: Array<{ id: string; name: string }>;
    };
    return body.devices ?? [];
  } catch {
    return [];
  }
}

export const DEVICE_REGISTRATION_POLL_DELAYS_MS: ReadonlyArray<number> = [
  0, 300, 600, 1000, 1500, 2500, 4000, 5000,
];

export async function waitForDeviceRegistration(
  getAccessToken: () => Promise<string | null>,
  deviceId: string,
  isCancelled: () => boolean
): Promise<boolean> {
  for (const delay of DEVICE_REGISTRATION_POLL_DELAYS_MS) {
    if (delay > 0) {
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
    if (isCancelled()) return false;
    const token = await getAccessToken();
    if (isCancelled()) return false;
    if (!token) continue;
    const devices = await fetchSpotifyDevices(token);
    if (isCancelled()) return false;
    if (devices.some((d) => d.id === deviceId)) return true;
  }
  return false;
}

async function putWithDeviceActivation(
  url: string,
  accessToken: string,
  deviceId: string,
  init?: RequestInit
): Promise<Response> {
  const send = () =>
    fetch(url, {
      method: 'PUT',
      ...init,
      headers: { Authorization: `Bearer ${accessToken}`, ...init?.headers },
    });

  let res = await send();
  if (res.status === 404) {
    await transferPlaybackToDevice(accessToken, deviceId);
    await new Promise((resolve) => setTimeout(resolve, 400));
    res = await send();
  }
  return res;
}

export async function playOnDevice(
  accessToken: string,
  deviceId: string,
  payload: { contextUri?: string; uris?: string[] }
): Promise<void> {
  const body: Record<string, unknown> = {};
  if (payload.contextUri) body.context_uri = payload.contextUri;
  if (payload.uris) body.uris = payload.uris;

  const res = await putWithDeviceActivation(
    `https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(deviceId)}`,
    accessToken,
    deviceId,
    {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }
  );

  if (res.status === 403) {
    throw new Error('spotify-premium-required');
  }
  if (!res.ok && res.status !== 204) {
    throw new Error(`Spotify play returned ${res.status}`);
  }
}

export async function setRepeatMode(
  accessToken: string,
  deviceId: string,
  state: 'off' | 'track' | 'context'
): Promise<void> {
  const res = await putWithDeviceActivation(
    `https://api.spotify.com/v1/me/player/repeat?state=${state}&device_id=${encodeURIComponent(deviceId)}`,
    accessToken,
    deviceId
  );
  if (res.status === 403) {
    throw new Error('spotify-premium-required');
  }
  if (!res.ok && res.status !== 204) {
    throw new Error(`Spotify repeat returned ${res.status}`);
  }
}

export async function setShuffle(
  accessToken: string,
  deviceId: string,
  on: boolean
): Promise<void> {
  const res = await putWithDeviceActivation(
    `https://api.spotify.com/v1/me/player/shuffle?state=${on ? 'true' : 'false'}&device_id=${encodeURIComponent(deviceId)}`,
    accessToken,
    deviceId
  );
  if (res.status === 403) {
    throw new Error('spotify-premium-required');
  }
  if (!res.ok && res.status !== 204) {
    throw new Error(`Spotify shuffle returned ${res.status}`);
  }
}

export function spotifyUriFromInput(input: string): string | null {
  return parseSpotifyResource(input)?.uri ?? null;
}
