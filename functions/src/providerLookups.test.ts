import { describe, expect, it, vi } from 'vitest';
import { HttpsError } from 'firebase-functions/v2/https';
import {
  lookupOpenWeather,
  lookupPexels,
  openWeatherUrl,
  parseOpenWeatherRequest,
  parsePexelsRequest,
  pexelsUrl,
  PEXELS_NOT_CONFIGURED_MESSAGE,
  PROVIDER_NOT_CONFIGURED,
  type ProviderGet,
} from './providerLookups';

const ok = (data: unknown): ProviderGet =>
  vi.fn<ProviderGet>().mockResolvedValue({ status: 200, data });

describe('OpenWeather lookup', () => {
  it('builds the request with the server key and imperial units', () => {
    const url = new URL(openWeatherUrl({ city: 'Orono, MN' }, 'k1'));
    expect(url.origin + url.pathname).toBe(
      'https://api.openweathermap.org/data/2.5/weather'
    );
    expect(url.searchParams.get('q')).toBe('Orono, MN');
    expect(url.searchParams.get('appid')).toBe('k1');
    expect(url.searchParams.get('units')).toBe('imperial');
    const byPlace = new URL(openWeatherUrl({ lat: 44.9, lon: -93.6 }, 'k1'));
    expect(byPlace.searchParams.get('lat')).toBe('44.9');
    expect(byPlace.searchParams.get('lon')).toBe('-93.6');
  });

  it('keeps a city from injecting its own parameters', () => {
    const url = new URL(openWeatherUrl({ city: 'x&appid=evil' }, 'k1'));
    expect(url.searchParams.getAll('appid')).toEqual(['k1']);
  });

  it.each([
    {},
    { city: '' },
    { city: 'x'.repeat(101) },
    { lat: 91, lon: 0 },
    { lat: 0, lon: '1' },
    { lat: Number.NaN, lon: 0 },
    null,
  ])('rejects %j', (raw) => {
    expect(() => parseOpenWeatherRequest(raw)).toThrow(HttpsError);
  });

  it('returns the provider body, including a not-found reply', async () => {
    const body = { cod: '404', message: 'city not found' };
    const get = vi
      .fn<ProviderGet>()
      .mockResolvedValue({ status: 404, data: body });
    await expect(
      lookupOpenWeather({ city: 'Nowhere' }, 'k1', get)
    ).resolves.toEqual(body);
  });

  it('never returns the provider body for a key rejection', async () => {
    const get = vi.fn<ProviderGet>().mockResolvedValue({
      status: 401,
      data: { cod: 401, message: 'Invalid API key k1' },
    });
    await expect(lookupOpenWeather({ city: 'x' }, 'k1', get)).resolves.toEqual({
      cod: 401,
    });
  });

  it('says not configured when the secret is empty', async () => {
    const get = ok({});
    await expect(lookupOpenWeather({ city: 'x' }, ' ', get)).rejects.toThrow(
      PROVIDER_NOT_CONFIGURED
    );
    expect(get).not.toHaveBeenCalled();
  });
});

describe('Pexels lookup', () => {
  it('searches landscape photos, or lists curated ones with no query', () => {
    const search = new URL(
      pexelsUrl({ query: 'lake & sky', page: 2, perPage: 24 })
    );
    expect(search.pathname).toBe('/v1/search');
    expect(search.searchParams.get('query')).toBe('lake & sky');
    expect(search.searchParams.get('orientation')).toBe('landscape');
    expect(search.searchParams.get('page')).toBe('2');
    const curated = new URL(pexelsUrl({ query: '', page: 1, perPage: 24 }));
    expect(curated.pathname).toBe('/v1/curated');
    expect(curated.searchParams.get('per_page')).toBe('24');
  });

  it('defaults paging and rejects out-of-range values', () => {
    expect(parsePexelsRequest({})).toEqual({
      query: '',
      page: 1,
      perPage: 24,
    });
    expect(() => parsePexelsRequest({ perPage: 81 })).toThrow(HttpsError);
    expect(() => parsePexelsRequest({ page: 0 })).toThrow(HttpsError);
    expect(() => parsePexelsRequest({ page: 1.5 })).toThrow(HttpsError);
    expect(() => parsePexelsRequest({ query: 'x'.repeat(101) })).toThrow(
      HttpsError
    );
  });

  it('sends the server key in the Authorization header', async () => {
    const get = ok({ photos: [] });
    await expect(lookupPexels({ query: 'x' }, 'pk', get)).resolves.toEqual({
      photos: [],
    });
    expect(get).toHaveBeenCalledWith(expect.any(String), {
      Authorization: 'pk',
    });
  });

  it('maps rate limits and errors without passing the body through', async () => {
    const limited = vi
      .fn<ProviderGet>()
      .mockResolvedValue({ status: 429, data: {} });
    await expect(lookupPexels({}, 'pk', limited)).rejects.toMatchObject({
      code: 'resource-exhausted',
    });
    const denied = vi
      .fn<ProviderGet>()
      .mockResolvedValue({ status: 403, data: { error: 'pk' } });
    await expect(lookupPexels({}, 'pk', denied)).rejects.toThrow(
      'Pexels API error: 403'
    );
  });

  it('says not configured when the secret is empty', async () => {
    await expect(lookupPexels({}, '', ok({}))).rejects.toThrow(
      PEXELS_NOT_CONFIGURED_MESSAGE
    );
  });
});
