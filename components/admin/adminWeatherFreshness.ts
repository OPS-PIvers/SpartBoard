export const WEATHER_FRESHNESS_RATIO = 0.9;

export interface StoredWeatherMeta {
  updatedAt?: unknown;
  temp?: unknown;
  source?: unknown;
  city?: unknown;
}

export const isStoredWeatherFresh = (
  stored: StoredWeatherMeta | undefined,
  opts: {
    source: string;
    cityKey: string;
    frequencyMinutes: number;
    now: number;
    checkedAt?: unknown;
  }
): boolean => {
  if (!stored || typeof stored.updatedAt !== 'number') return false;
  if (typeof stored.temp !== 'number' || !Number.isFinite(stored.temp)) {
    return false;
  }
  if (stored.source !== opts.source) return false;
  if (opts.source === 'openweather' && (stored.city ?? '') !== opts.cityKey) {
    return false;
  }
  const lastTouch =
    typeof opts.checkedAt === 'number' && opts.checkedAt > stored.updatedAt
      ? opts.checkedAt
      : stored.updatedAt;
  const age = opts.now - lastTouch;
  const maxAge = opts.frequencyMinutes * 60 * 1000 * WEATHER_FRESHNESS_RATIO;
  return age >= 0 && age < maxAge;
};

const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>)
            .filter(([, x]) => x !== undefined)
            .sort(([a], [b]) => (a < b ? -1 : 1))
        )
      : v
  );

const COMPARED_KEYS = [
  'temp',
  'feelsLike',
  'condition',
  'locationName',
  'source',
  'city',
  'details',
] as const;

export const isWeatherUnchanged = (
  stored: Record<string, unknown> | undefined,
  next: Record<string, unknown>
): boolean =>
  !!stored &&
  COMPARED_KEYS.every(
    (key) => canonical(stored[key] ?? null) === canonical(next[key] ?? null)
  );
