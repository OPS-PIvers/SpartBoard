import { onCall, HttpsError } from 'firebase-functions/v2/https';
import axios from 'axios';
import * as admin from './firebaseAdmin';
import { ALLOWED_ORIGINS } from './classlinkShared';
import './functionsInit';
import { OPENWEATHER_API_KEY, PEXELS_API_KEY } from './secrets';
import { assertViewAsAllowed } from './viewAsGuard';
import { assertAiTeacherCaller } from './aiCallerGate';
import { safeErr } from './safeLog';

export const OPENWEATHER_URL =
  'https://api.openweathermap.org/data/2.5/weather';
export const PEXELS_BASE = 'https://api.pexels.com/v1';
export const PROVIDER_NOT_CONFIGURED = 'not-configured';
export const PEXELS_NOT_CONFIGURED_MESSAGE = 'Pexels API key not configured';
export const PEXELS_RATE_LIMIT_MESSAGE =
  'Rate limit reached. Try again shortly.';

const MAX_CITY_CHARS = 100;
const MAX_QUERY_CHARS = 100;
const MAX_PAGE = 1000;
const MAX_PER_PAGE = 80;
const MAX_RESPONSE_BYTES = 1_048_576;

export type OpenWeatherRequest =
  { city: string } | { lat: number; lon: number };

export interface PexelsRequest {
  query: string;
  page: number;
  perPage: number;
}

export interface ProviderResponse {
  status: number;
  data: unknown;
}

export type ProviderGet = (
  url: string,
  headers: Record<string, string>
) => Promise<ProviderResponse>;

function isFiniteInRange(value: unknown, min: number, max: number): boolean {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= min &&
    value <= max
  );
}

export function parseOpenWeatherRequest(raw: unknown): OpenWeatherRequest {
  const d = (raw ?? {}) as Record<string, unknown>;
  if (typeof d.city === 'string') {
    const city = d.city.trim();
    if (!city || city.length > MAX_CITY_CHARS)
      throw new HttpsError('invalid-argument', 'city is invalid.');
    return { city };
  }
  if (isFiniteInRange(d.lat, -90, 90) && isFiniteInRange(d.lon, -180, 180))
    return { lat: d.lat as number, lon: d.lon as number };
  throw new HttpsError('invalid-argument', 'city or lat and lon is required.');
}

function positiveInt(value: unknown, fallback: number, max: number): number {
  if (value === undefined) return fallback;
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > max
  )
    throw new HttpsError('invalid-argument', 'page or perPage is invalid.');
  return value;
}

export function parsePexelsRequest(raw: unknown): PexelsRequest {
  const d = (raw ?? {}) as Record<string, unknown>;
  const query = typeof d.query === 'string' ? d.query.trim() : '';
  if (query.length > MAX_QUERY_CHARS)
    throw new HttpsError('invalid-argument', 'query is too long.');
  return {
    query,
    page: positiveInt(d.page, 1, MAX_PAGE),
    perPage: positiveInt(d.perPage, 24, MAX_PER_PAGE),
  };
}

export function openWeatherUrl(req: OpenWeatherRequest, key: string): string {
  const params = new URLSearchParams(
    'city' in req
      ? { q: req.city }
      : { lat: String(req.lat), lon: String(req.lon) }
  );
  params.set('appid', key);
  params.set('units', 'imperial');
  return `${OPENWEATHER_URL}?${params.toString()}`;
}

export function pexelsUrl(req: PexelsRequest): string {
  const params = new URLSearchParams({
    page: String(req.page),
    per_page: String(req.perPage),
  });
  if (!req.query) return `${PEXELS_BASE}/curated?${params.toString()}`;
  params.set('query', req.query);
  params.set('orientation', 'landscape');
  return `${PEXELS_BASE}/search?${params.toString()}`;
}

export async function lookupOpenWeather(
  raw: unknown,
  key: string,
  get: ProviderGet
): Promise<unknown> {
  const req = parseOpenWeatherRequest(raw);
  if (!key.trim())
    throw new HttpsError('failed-precondition', PROVIDER_NOT_CONFIGURED);
  const res = await get(openWeatherUrl(req, key.trim()), {});
  if (res.status === 401) return { cod: 401 };
  return res.data;
}

export async function lookupPexels(
  raw: unknown,
  key: string,
  get: ProviderGet
): Promise<unknown> {
  const req = parsePexelsRequest(raw);
  if (!key.trim())
    throw new HttpsError('failed-precondition', PEXELS_NOT_CONFIGURED_MESSAGE);
  const res = await get(pexelsUrl(req), { Authorization: key.trim() });
  if (res.status === 429)
    throw new HttpsError('resource-exhausted', PEXELS_RATE_LIMIT_MESSAGE);
  if (res.status < 200 || res.status >= 300)
    throw new HttpsError('unavailable', `Pexels API error: ${res.status}`);
  return res.data;
}

const providerGet: ProviderGet = async (url, headers) => {
  const res = await axios.get<unknown>(url, {
    headers: { Accept: 'application/json', ...headers },
    maxContentLength: MAX_RESPONSE_BYTES,
    maxBodyLength: MAX_RESPONSE_BYTES,
    maxRedirects: 0,
    timeout: 15_000,
    validateStatus: () => true,
  });
  return { status: res.status, data: res.data };
};

async function runLookup(
  provider: string,
  lookup: () => Promise<unknown>
): Promise<unknown> {
  try {
    return await lookup();
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    console.error(`${provider} lookup failed:`, safeErr(error));
    throw new HttpsError('unavailable', `${provider} lookup failed.`);
  }
}

export const openWeatherCurrentV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 30,
    cors: ALLOWED_ORIGINS,
    secrets: [OPENWEATHER_API_KEY],
  },
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    if (!request.auth)
      throw new HttpsError('unauthenticated', 'Sign in required.');
    await assertAiTeacherCaller(admin.firestore(), request.auth.token);
    return runLookup('OpenWeather', () =>
      lookupOpenWeather(request.data, OPENWEATHER_API_KEY.value(), providerGet)
    );
  }
);

export const pexelsPhotosV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 30,
    cors: ALLOWED_ORIGINS,
    secrets: [PEXELS_API_KEY],
  },
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    if (!request.auth)
      throw new HttpsError('unauthenticated', 'Sign in required.');
    await assertAiTeacherCaller(admin.firestore(), request.auth.token);
    return runLookup('Pexels', () =>
      lookupPexels(request.data, PEXELS_API_KEY.value(), providerGet)
    );
  }
);
