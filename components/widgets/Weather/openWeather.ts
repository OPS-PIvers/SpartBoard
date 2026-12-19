import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import type { OpenWeatherData } from './constants';

export type OpenWeatherQuery = { city: string } | { lat: number; lon: number };

export class OpenWeatherNotConfiguredError extends Error {
  constructor() {
    super('OpenWeather is not configured');
    this.name = 'OpenWeatherNotConfiguredError';
  }
}

function isNotConfigured(error: unknown): boolean {
  const e = error as { code?: unknown; message?: unknown } | null;
  return (
    e?.code === 'functions/failed-precondition' &&
    e.message === 'not-configured'
  );
}

export async function fetchOpenWeatherCurrent(
  query: OpenWeatherQuery
): Promise<OpenWeatherData> {
  const lookup = httpsCallable<OpenWeatherQuery, OpenWeatherData>(
    functions,
    'openWeatherCurrentV1'
  );
  try {
    return (await lookup(query)).data;
  } catch (error) {
    if (isNotConfigured(error)) throw new OpenWeatherNotConfiguredError();
    throw error;
  }
}
