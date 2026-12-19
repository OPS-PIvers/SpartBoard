import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fetchOpenWeatherCurrent,
  OpenWeatherNotConfiguredError,
} from './openWeather';

const mocks = vi.hoisted(() => ({ lookup: vi.fn(), names: [] as string[] }));

vi.mock('@/config/firebase', () => ({ functions: {} }));
vi.mock('firebase/functions', () => ({
  httpsCallable: (_functions: unknown, name: string) => {
    mocks.names.push(name);
    return mocks.lookup;
  },
}));

describe('fetchOpenWeatherCurrent', () => {
  beforeEach(() => {
    mocks.lookup.mockReset();
    mocks.names.length = 0;
  });

  it('asks the server lookup and returns the provider reading', async () => {
    mocks.lookup.mockResolvedValue({ data: { cod: 200, name: 'Orono' } });
    await expect(fetchOpenWeatherCurrent({ city: 'Orono' })).resolves.toEqual({
      cod: 200,
      name: 'Orono',
    });
    expect(mocks.names).toEqual(['openWeatherCurrentV1']);
    expect(mocks.lookup).toHaveBeenCalledWith({ city: 'Orono' });
  });

  it('reports a missing server key as not configured', async () => {
    mocks.lookup.mockRejectedValue(
      Object.assign(new Error('not-configured'), {
        code: 'functions/failed-precondition',
      })
    );
    await expect(
      fetchOpenWeatherCurrent({ lat: 1, lon: 2 })
    ).rejects.toBeInstanceOf(OpenWeatherNotConfiguredError);
  });

  it('passes other failures through', async () => {
    const failure = Object.assign(new Error('boom'), {
      code: 'functions/unavailable',
    });
    mocks.lookup.mockRejectedValue(failure);
    await expect(fetchOpenWeatherCurrent({ city: 'x' })).rejects.toBe(failure);
  });
});
