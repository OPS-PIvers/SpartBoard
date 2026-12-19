import { render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminWeatherFetcher } from './AdminWeatherFetcher';
import {
  isStoredWeatherFresh,
  isWeatherUnchanged,
} from './adminWeatherFreshness';

const mocks = vi.hoisted(() => ({
  getDoc: vi.fn(),
  setDoc: vi.fn(),
  proxy: vi.fn(),
  openWeather: vi.fn(),
  config: {
    fetchingStrategy: 'admin_proxy',
    updateFrequencyMinutes: 15,
    temperatureRanges: [],
    source: 'earth_networks',
  },
}));

vi.mock('@/config/firebase', () => ({ db: {}, functions: {} }));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, collection: string, id: string) => ({
    path: `${collection}/${id}`,
  }),
  getDoc: mocks.getDoc,
  setDoc: mocks.setDoc,
}));
vi.mock('firebase/functions', () => ({
  httpsCallable: (_functions: unknown, name: string) =>
    name === 'openWeatherCurrentV1' ? mocks.openWeather : mocks.proxy,
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    featurePermissions: [{ widgetType: 'weather', config: mocks.config }],
  }),
}));

const FIFTEEN_MIN = 15 * 60 * 1000;

const snapshot = (data: Record<string, unknown> | null) => ({
  exists: () => data !== null,
  data: () => data ?? undefined,
});

describe('AdminWeatherFetcher freshness check', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('[]', { status: 200 })
    );
    mocks.getDoc.mockReset();
    mocks.setDoc.mockReset().mockResolvedValue(undefined);
    mocks.proxy
      .mockReset()
      .mockResolvedValue({ data: { o: { t: 40, ic: 0 } } });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('skips the fetch and write when stored data is fresh', async () => {
    mocks.getDoc.mockResolvedValue(
      snapshot({
        updatedAt: Date.now() - 60 * 1000,
        source: 'earth_networks',
        temp: 40,
      })
    );

    render(<AdminWeatherFetcher />);

    await waitFor(() => expect(mocks.getDoc).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(mocks.proxy).not.toHaveBeenCalled();
    expect(mocks.setDoc).not.toHaveBeenCalled();
  });

  it('fetches and writes when stored data is stale', async () => {
    mocks.getDoc.mockResolvedValue(
      snapshot({
        updatedAt: Date.now() - FIFTEEN_MIN,
        source: 'earth_networks',
      })
    );

    render(<AdminWeatherFetcher />);

    await waitFor(() => expect(mocks.setDoc).toHaveBeenCalledTimes(1));
    expect(mocks.proxy).toHaveBeenCalledTimes(1);
    expect(mocks.setDoc.mock.calls[0][1]).toMatchObject({
      temp: 40,
      condition: 'sunny',
      source: 'earth_networks',
    });
  });

  it('fetches and writes when no stored data exists', async () => {
    mocks.getDoc.mockResolvedValue(snapshot(null));

    render(<AdminWeatherFetcher />);

    await waitFor(() => expect(mocks.setDoc).toHaveBeenCalledTimes(1));
    expect(mocks.proxy).toHaveBeenCalledTimes(1);
  });

  it('stamps lastCheckedAt instead of rewriting unchanged values', async () => {
    mocks.getDoc.mockResolvedValue(snapshot(null));
    const first = render(<AdminWeatherFetcher />);
    await waitFor(() => expect(mocks.setDoc).toHaveBeenCalledTimes(1));
    const written = mocks.setDoc.mock.calls[0][1] as Record<string, unknown>;
    first.unmount();

    mocks.setDoc.mockClear();
    mocks.getDoc.mockResolvedValue(
      snapshot({ ...written, updatedAt: Date.now() - FIFTEEN_MIN })
    );
    render(<AdminWeatherFetcher />);

    await waitFor(() => expect(mocks.setDoc).toHaveBeenCalledTimes(1));
    expect(mocks.setDoc.mock.calls[0][0]).toEqual({
      path: 'global_weather/status',
    });
    expect(mocks.setDoc.mock.calls[0][1]).toHaveProperty('lastCheckedAt');
  });

  it('rewrites the current doc when a value changed', async () => {
    mocks.getDoc.mockResolvedValue(
      snapshot({
        updatedAt: Date.now() - FIFTEEN_MIN,
        source: 'earth_networks',
        city: '',
        temp: 12,
        condition: 'sunny',
      })
    );

    render(<AdminWeatherFetcher />);

    await waitFor(() => expect(mocks.setDoc).toHaveBeenCalledTimes(1));
    expect(mocks.setDoc.mock.calls[0][0]).toEqual({
      path: 'global_weather/current',
    });
  });

  it('skips the fetch when another tab recently stamped lastCheckedAt', async () => {
    mocks.getDoc.mockImplementation((ref: { path: string }) =>
      Promise.resolve(
        ref.path === 'global_weather/status'
          ? snapshot({ lastCheckedAt: Date.now() - 60 * 1000 })
          : snapshot({
              updatedAt: Date.now() - 2 * FIFTEEN_MIN,
              source: 'earth_networks',
              temp: 40,
            })
      )
    );

    render(<AdminWeatherFetcher />);

    await waitFor(() => expect(mocks.getDoc).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(mocks.proxy).not.toHaveBeenCalled();
    expect(mocks.setDoc).not.toHaveBeenCalled();
  });

  it('still fetches when the freshness read fails', async () => {
    mocks.getDoc.mockRejectedValue(new Error('offline'));

    render(<AdminWeatherFetcher />);

    await waitFor(() => expect(mocks.setDoc).toHaveBeenCalledTimes(1));
  });
});

describe('AdminWeatherFetcher when the station has no temperature', () => {
  const stationWithoutTemp = {
    data: { o: { t: null, fl: null, ic: 264, h: 100, wsa: 5.5 } },
  };

  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('[]', { status: 200 })
    );
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.getDoc.mockReset().mockResolvedValue(snapshot(null));
    mocks.setDoc.mockReset().mockResolvedValue(undefined);
    mocks.proxy.mockReset().mockResolvedValue(stationWithoutTemp);
    mocks.openWeather.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('fills temperature from OpenWeather instead of storing null', async () => {
    mocks.openWeather.mockResolvedValue({
      data: {
        cod: 200,
        name: 'Orono',
        main: { temp: 47.3, feels_like: 44.1, humidity: 90 },
        weather: [{ main: 'Clouds' }],
      },
    });

    render(<AdminWeatherFetcher />);

    await waitFor(() => expect(mocks.setDoc).toHaveBeenCalledTimes(1));
    expect(mocks.openWeather).toHaveBeenCalledWith({
      lat: expect.any(Number) as number,
      lon: expect.any(Number) as number,
    });
    expect(globalThis.fetch).not.toHaveBeenCalledWith(
      expect.stringContaining('openweathermap'),
      expect.anything()
    );
    expect(mocks.setDoc.mock.calls[0][1]).toMatchObject({
      temp: 47.3,
      feelsLike: 44.1,
      condition: 'cloudy',
      source: 'earth_networks',
      locationName: 'Orono IS',
    });
  });

  it('writes nothing when the fallback also fails', async () => {
    mocks.openWeather.mockResolvedValue({ data: { cod: 401 } });

    render(<AdminWeatherFetcher />);

    await waitFor(() => expect(mocks.proxy).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(mocks.setDoc).not.toHaveBeenCalled();
  });
});

describe('isStoredWeatherFresh', () => {
  const now = 1_000_000_000;
  const base = {
    source: 'openweather',
    cityKey: 'Orono',
    frequencyMinutes: 15,
    now,
  };

  it('is fresh just under 0.9x the interval', () => {
    expect(
      isStoredWeatherFresh(
        {
          updatedAt: now - 0.89 * FIFTEEN_MIN,
          source: 'openweather',
          city: 'Orono',
          temp: 40,
        },
        base
      )
    ).toBe(true);
  });

  it('is stale at 0.9x the interval', () => {
    expect(
      isStoredWeatherFresh(
        {
          updatedAt: now - 0.9 * FIFTEEN_MIN,
          source: 'openweather',
          city: 'Orono',
        },
        base
      )
    ).toBe(false);
  });

  it('is stale when the source or city changed', () => {
    expect(
      isStoredWeatherFresh(
        { updatedAt: now, source: 'earth_networks', city: 'Orono' },
        base
      )
    ).toBe(false);
    expect(
      isStoredWeatherFresh(
        { updatedAt: now, source: 'openweather', city: 'Wayzata' },
        base
      )
    ).toBe(false);
  });

  it('is stale when an older client stored a blank temperature', () => {
    expect(
      isStoredWeatherFresh(
        { updatedAt: now, source: 'openweather', city: 'Orono', temp: null },
        base
      )
    ).toBe(false);
  });

  it('is stale when updatedAt is missing', () => {
    expect(isStoredWeatherFresh(undefined, base)).toBe(false);
    expect(
      isStoredWeatherFresh({ source: 'openweather', city: 'Orono' }, base)
    ).toBe(false);
  });
});

describe('isWeatherUnchanged', () => {
  const stored = {
    temp: 40,
    feelsLike: 37,
    condition: 'sunny',
    locationName: 'Orono IS',
    source: 'earth_networks',
    city: '',
    updatedAt: 1,
    details: { high: 50, uvHours: { date: '2026-11-18', values: [0, 1] } },
  };

  it('ignores updatedAt, key order and undefined fields', () => {
    expect(
      isWeatherUnchanged(stored, {
        city: '',
        source: 'earth_networks',
        details: { uvHours: { values: [0, 1], date: '2026-11-18' }, high: 50 },
        locationName: 'Orono IS',
        condition: 'sunny',
        feelsLike: 37,
        temp: 40,
      })
    ).toBe(true);
  });

  it('detects a changed value, nested detail or missing stored doc', () => {
    const { temp: _t, ...rest } = stored;
    expect(isWeatherUnchanged(stored, { ...rest, temp: 41 })).toBe(false);
    expect(
      isWeatherUnchanged(stored, {
        ...rest,
        temp: 40,
        details: { high: 51, uvHours: { date: '2026-11-18', values: [0, 1] } },
      })
    ).toBe(false);
    expect(isWeatherUnchanged(undefined, { ...rest, temp: 40 })).toBe(false);
  });
});

describe('isStoredWeatherFresh with lastCheckedAt', () => {
  const now = 1_000_000_000;
  const opts = {
    source: 'openweather',
    cityKey: 'Orono',
    frequencyMinutes: 15,
    now,
  };
  const stored = {
    updatedAt: now - 2 * FIFTEEN_MIN,
    source: 'openweather',
    city: 'Orono',
    temp: 40,
  };

  it('is fresh when lastCheckedAt is recent and stale without it', () => {
    expect(isStoredWeatherFresh(stored, opts)).toBe(false);
    expect(
      isStoredWeatherFresh(stored, { ...opts, checkedAt: now - 1000 })
    ).toBe(true);
    expect(
      isStoredWeatherFresh(stored, { ...opts, checkedAt: now - FIFTEEN_MIN })
    ).toBe(false);
  });
});
