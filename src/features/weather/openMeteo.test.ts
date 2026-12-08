import { describe, expect, it, vi } from 'vitest';
import { fetchForecast, getPlaceById, searchPlaces, WeatherServiceError } from './openMeteo.js';

function fakeFetch(body: unknown, status = 200) {
  return vi.fn<typeof fetch>(() =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    ),
  );
}

function rejectingFetch() {
  return vi.fn<typeof fetch>(() => Promise.reject(new TypeError('fetch failed')));
}

const FORECAST_FIXTURE = {
  current: {
    time: '2026-12-08T10:45',
    temperature_2m: 38.3,
    apparent_temperature: 28.9,
    relative_humidity_2m: 58,
    weather_code: 0,
    wind_speed_10m: 10.9,
    wind_direction_10m: 271,
  },
  daily: {
    time: ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'],
    weather_code: [3, 3, 3, 71, 3, 3],
    temperature_2m_max: [40.4, 44.0, 43.2, 43.3, 44.0, 44.4],
    temperature_2m_min: [31.8, 32.3, 33.0, 36.3, 34.7, 32.9],
    precipitation_probability_max: [0, 4, 9, 27, 8, 1] as (number | null)[],
  },
};

const PLACE = { latitude: 43.65737, longitude: -70.2589, timezone: 'America/New_York' };

function requestedUrl(f: ReturnType<typeof fakeFetch>): URL {
  return new URL(f.mock.calls[0]?.[0] as string);
}

describe('searchPlaces', () => {
  it('maps search results', async () => {
    const f = fakeFetch({
      results: [
        {
          id: 4975802,
          name: 'Portland',
          latitude: 43.65737,
          longitude: -70.2589,
          country_code: 'US',
          country: 'United States',
          admin1: 'Maine',
          timezone: 'America/New_York',
        },
      ],
    });
    expect(await searchPlaces(f, 'Portland, Maine')).toEqual([
      {
        id: 4975802,
        name: 'Portland',
        admin1: 'Maine',
        country: 'United States',
        countryCode: 'US',
        latitude: 43.65737,
        longitude: -70.2589,
        timezone: 'America/New_York',
      },
    ]);
    const url = requestedUrl(f);
    expect(url.origin).toBe('https://geocoding-api.open-meteo.com');
    expect(url.searchParams.get('name')).toBe('Portland, Maine');
    expect(url.searchParams.get('count')).toBe('10');
    expect(url.searchParams.get('language')).toBe('en');
    expect(url.searchParams.get('format')).toBe('json');
    expect(url.searchParams.has('countryCode')).toBe(false);
  });

  it('maps missing admin1 and country to null', async () => {
    const f = fakeFetch({
      results: [
        {
          id: 1,
          name: 'Nowhere',
          latitude: 1,
          longitude: 2,
          country_code: 'XX',
          timezone: 'UTC',
        },
      ],
    });
    const [place] = await searchPlaces(f, 'Nowhere');
    expect(place?.admin1).toBeNull();
    expect(place?.country).toBeNull();
  });

  it('passes countryCode and count', async () => {
    const f = fakeFetch({ results: [] });
    await searchPlaces(f, '90210', { count: 1, countryCode: 'US' });
    const url = requestedUrl(f);
    expect(url.searchParams.get('countryCode')).toBe('US');
    expect(url.searchParams.get('count')).toBe('1');
  });

  it('returns [] when the results key is absent', async () => {
    expect(await searchPlaces(fakeFetch({ generationtime_ms: 0.08 }), 'zzzzqqqx')).toEqual([]);
  });

  it('throws WeatherServiceError on a non-2xx response', async () => {
    await expect(searchPlaces(fakeFetch({}, 500), 'x')).rejects.toBeInstanceOf(WeatherServiceError);
  });

  it('throws WeatherServiceError on a rejected fetch', async () => {
    await expect(searchPlaces(rejectingFetch(), 'x')).rejects.toBeInstanceOf(WeatherServiceError);
  });

  it('sends a timeout signal', async () => {
    const f = fakeFetch({ results: [] });
    await searchPlaces(f, 'x');
    const init = f.mock.calls[0]?.[1];
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('times out after 5 seconds by default and honors timeoutMs', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const f = fakeFetch({ results: [] });
    await searchPlaces(f, 'x');
    await searchPlaces(f, 'x', { timeoutMs: 2500 });
    expect(timeout.mock.calls.map((c) => c[0])).toEqual([5000, 2500]);
    expect(f.mock.calls[1]?.[1]?.signal).toBe(timeout.mock.results[1]?.value);
    timeout.mockRestore();
  });

  it('skips a result row that cannot be mapped and keeps the others', async () => {
    const good = {
      id: 1,
      name: 'Good',
      latitude: 1,
      longitude: 2,
      country_code: 'US',
      timezone: 'UTC',
    };
    const noCountryCode = { id: 2, name: 'Bad', latitude: 1, longitude: 2, timezone: 'UTC' };
    const places = await searchPlaces(
      fakeFetch({ results: [good, noCountryCode, 'junk', { ...good, id: 3 }] }),
      'x',
    );
    expect(places.map((p) => p.id)).toEqual([1, 3]);
  });

  it('throws WeatherServiceError when results is not an array', async () => {
    await expect(searchPlaces(fakeFetch({ results: 'nope' }), 'x')).rejects.toBeInstanceOf(
      WeatherServiceError,
    );
  });
});

describe('getPlaceById', () => {
  it('returns null on 404', async () => {
    expect(await getPlaceById(fakeFetch({ error: true }, 404), 1)).toBeNull();
  });

  it('returns null on 400, which Open-Meteo sends for an unknown id', async () => {
    expect(await getPlaceById(fakeFetch({ error: true, reason: 'Not found' }, 400), 1)).toBeNull();
  });

  it('throws WeatherServiceError on any other non-2xx response', async () => {
    for (const status of [401, 429, 500, 503]) {
      await expect(getPlaceById(fakeFetch({}, status), 1)).rejects.toBeInstanceOf(
        WeatherServiceError,
      );
    }
  });

  it('maps a found place and requests the id', async () => {
    const f = fakeFetch({
      id: 4975802,
      name: 'Portland',
      latitude: 43.65737,
      longitude: -70.2589,
      country_code: 'US',
      country: 'United States',
      admin1: 'Maine',
      timezone: 'America/New_York',
    });
    expect(await getPlaceById(f, 4975802)).toMatchObject({ id: 4975802, name: 'Portland' });
    const url = requestedUrl(f);
    expect(url.pathname).toBe('/v1/get');
    expect(url.searchParams.get('id')).toBe('4975802');
  });

  it('throws WeatherServiceError on a network error', async () => {
    await expect(getPlaceById(rejectingFetch(), 1)).rejects.toBeInstanceOf(WeatherServiceError);
  });
});

describe('fetchForecast', () => {
  it('maps a forecast', async () => {
    const f = fakeFetch(FORECAST_FIXTURE);
    const fc = await fetchForecast(f, PLACE);
    expect(fc.current).toEqual({
      tempF: 38.3,
      feelsLikeF: 28.9,
      weatherCode: 0,
      humidity: 58,
      windMph: 10.9,
      windDirectionDeg: 271,
    });
    expect(fc.days).toHaveLength(6);
    expect(fc.days[0]).toEqual({
      date: '2026-12-08',
      weatherCode: 3,
      highF: 40.4,
      lowF: 31.8,
      precipChance: 0,
    });
    const url = requestedUrl(f);
    expect(url.origin).toBe('https://api.open-meteo.com');
    expect(url.searchParams.get('latitude')).toBe('43.65737');
    expect(url.searchParams.get('longitude')).toBe('-70.2589');
    expect(url.searchParams.get('timezone')).toBe('America/New_York');
    expect(url.searchParams.get('temperature_unit')).toBe('fahrenheit');
    expect(url.searchParams.get('wind_speed_unit')).toBe('mph');
    expect(url.searchParams.get('forecast_days')).toBe('6');
  });

  it('keeps a null precipitation chance as null', async () => {
    const body = structuredClone(FORECAST_FIXTURE);
    body.daily.precipitation_probability_max[2] = null;
    expect((await fetchForecast(fakeFetch(body), PLACE)).days[2]?.precipChance).toBeNull();
  });

  it('throws WeatherServiceError on 500, on a rejected fetch, and on a body with no daily block', async () => {
    await expect(fetchForecast(fakeFetch({}, 500), PLACE)).rejects.toBeInstanceOf(
      WeatherServiceError,
    );
    await expect(fetchForecast(rejectingFetch(), PLACE)).rejects.toBeInstanceOf(
      WeatherServiceError,
    );
    await expect(
      fetchForecast(fakeFetch({ current: FORECAST_FIXTURE.current }), PLACE),
    ).rejects.toBeInstanceOf(WeatherServiceError);
  });
});
