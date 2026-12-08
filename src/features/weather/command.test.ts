import { describe, expect, it, vi } from 'vitest';
import { createTtlCache } from './cache.js';
import {
  NOT_FOUND,
  NOT_FOUND_PLACE,
  UNAVAILABLE,
  getLocationChoices,
  getWeatherReply,
} from './command.js';
import type { Forecast } from './openMeteo.js';

const PORTLAND = {
  id: 4975802,
  name: 'Portland',
  admin1: 'Maine',
  country: 'United States',
  country_code: 'US',
  latitude: 43.66,
  longitude: -70.25,
  timezone: 'America/New_York',
};

const FORECAST_BODY = {
  current: {
    temperature_2m: 72,
    apparent_temperature: 74,
    relative_humidity_2m: 50,
    weather_code: 1,
    wind_speed_10m: 5,
    wind_direction_10m: 90,
  },
  daily: {
    time: ['2026-12-08', '2026-12-09'],
    weather_code: [1, 3],
    temperature_2m_max: [75, 70],
    temperature_2m_min: [60, 55],
    precipitation_probability_max: [10, 20],
  },
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

interface Opts {
  results?: unknown[];
  byId?: unknown;
  searchStatus?: number;
  forecastStatus?: number;
}

function fakeFetch(opts: Opts = {}) {
  return vi.fn<typeof fetch>((input) => {
    const url = new URL(input as string);
    if (url.pathname.endsWith('/v1/forecast')) {
      return Promise.resolve(json(FORECAST_BODY, opts.forecastStatus ?? 200));
    }
    if (url.pathname.endsWith('/v1/get')) {
      return Promise.resolve(opts.byId === undefined ? json({}, 404) : json(opts.byId));
    }
    return Promise.resolve(json({ results: opts.results ?? [] }, opts.searchStatus ?? 200));
  });
}

function forecastCalls(f: ReturnType<typeof fakeFetch>): number {
  return f.mock.calls.filter((c) => (c[0] as string).includes('/v1/forecast')).length;
}

function deps(f: typeof fetch) {
  return { fetch: f, cache: createTtlCache<Forecast>(60_000) };
}

describe('getWeatherReply', () => {
  it('returns a formatted forecast for a known place', async () => {
    const reply = await getWeatherReply(deps(fakeFetch({ results: [PORTLAND] })), 'Portland, ME');
    expect(reply.kind).toBe('ok');
    if (reply.kind !== 'ok') return;
    expect(reply.title).toBe('Weather for Portland, Maine, US');
    expect(reply.body).toContain('72°F (22°C)');
    expect(reply.footer).toBe('Weather data by Open-Meteo.com');
  });

  it('returns NOT_FOUND privately for an unknown place', async () => {
    const reply = await getWeatherReply(deps(fakeFetch()), 'zzzz');
    expect(reply).toEqual({
      kind: 'private',
      message: `Couldn't find a location matching "zzzz".`,
    });
    expect(NOT_FOUND('zzzz')).toBe(`Couldn't find a location matching "zzzz".`);
  });

  it('truncates long input in the not-found message to 80 characters', async () => {
    const reply = await getWeatherReply(deps(fakeFetch()), 'x'.repeat(100));
    expect(reply).toEqual({ kind: 'private', message: NOT_FOUND('x'.repeat(80)) });
  });

  it('uses the generic message for an unresolvable place: value', async () => {
    const reply = await getWeatherReply(deps(fakeFetch()), 'place:999');
    expect(reply).toEqual({ kind: 'private', message: NOT_FOUND_PLACE });
    expect(NOT_FOUND_PLACE).toBe("Couldn't find that location.");
  });

  it('returns UNAVAILABLE privately when the forecast request fails', async () => {
    const reply = await getWeatherReply(
      deps(fakeFetch({ results: [PORTLAND], forecastStatus: 500 })),
      'Portland',
    );
    expect(reply).toEqual({ kind: 'private', message: UNAVAILABLE });
  });

  it('returns UNAVAILABLE privately when the location search fails', async () => {
    const reply = await getWeatherReply(deps(fakeFetch({ searchStatus: 500 })), 'Portland');
    expect(reply).toEqual({ kind: 'private', message: UNAVAILABLE });
  });

  it('serves a repeat request from the cache', async () => {
    const f = fakeFetch({ results: [PORTLAND] });
    const d = deps(f);
    await getWeatherReply(d, 'Portland');
    await getWeatherReply(d, 'Portland');
    expect(forecastCalls(f)).toBe(1);
  });

  it('propagates errors that are not WeatherServiceError', async () => {
    const cache = {
      get: () => {
        throw new Error('boom');
      },
      set: () => undefined,
    };
    const f = fakeFetch({ results: [PORTLAND] });
    await expect(getWeatherReply({ fetch: f, cache }, 'Portland')).rejects.toThrow('boom');
  });
});

describe('getLocationChoices', () => {
  it('offers labelled choices', async () => {
    const f = fakeFetch({ results: [PORTLAND] });
    expect(await getLocationChoices(f, 'Portl')).toEqual([
      { name: 'Portland, Maine, US', value: 'place:4975802' },
    ]);
    const url = new URL(f.mock.calls[0]?.[0] as string);
    expect(url.searchParams.get('count')).toBe('10');
  });

  it('truncates choice names to 100 characters', async () => {
    const f = fakeFetch({ results: [{ ...PORTLAND, name: 'N'.repeat(150) }] });
    const [choice] = await getLocationChoices(f, 'NN');
    expect(choice?.name).toHaveLength(100);
  });

  it('offers nothing for fewer than 2 characters and does not fetch', async () => {
    const f = fakeFetch({ results: [PORTLAND] });
    expect(await getLocationChoices(f, 'P')).toEqual([]);
    expect(await getLocationChoices(f, '')).toEqual([]);
    expect(f).not.toHaveBeenCalled();
  });

  it('offers nothing when the search fails', async () => {
    expect(await getLocationChoices(fakeFetch({ searchStatus: 500 }), 'Portl')).toEqual([]);
  });

  it('retries "city state" with a comma', async () => {
    const f = vi.fn<typeof fetch>((input) => {
      const name = new URL(input as string).searchParams.get('name');
      return Promise.resolve(json(name === 'portland, me' ? { results: [PORTLAND] } : {}));
    });
    expect(await getLocationChoices(f, 'portland me')).toEqual([
      { name: 'Portland, Maine, US', value: 'place:4975802' },
    ]);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('gives its searches 2.5 seconds in total, to answer within the 3 second limit', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    try {
      await getLocationChoices(fakeFetch({ results: [PORTLAND] }), 'Portl');
      expect(timeout.mock.calls.map((c) => c[0])).toEqual([2500]);
    } finally {
      timeout.mockRestore();
      vi.useRealTimers();
    }
  });
});
