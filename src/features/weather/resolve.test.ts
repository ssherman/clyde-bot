import { describe, expect, it, vi } from 'vitest';
import { placeChoiceValue, resolvePlace } from './resolve.js';

function raw(id: number, name: string, countryCode: string) {
  return {
    id,
    name,
    admin1: null,
    country: null,
    country_code: countryCode,
    latitude: 1,
    longitude: 2,
    timezone: 'UTC',
  };
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

/** Fake fetch routing by URL: /search returns `results`, /get returns `byId`. */
function fakeFetch(opts: { results?: unknown[]; byId?: unknown } = {}) {
  return vi.fn<typeof fetch>((input) => {
    const url = new URL(input as string);
    if (url.pathname.endsWith('/v1/get')) {
      return Promise.resolve(opts.byId === undefined ? json({}, 404) : json(opts.byId));
    }
    return Promise.resolve(json(opts.results === undefined ? {} : { results: opts.results }));
  });
}

function urlOf(f: ReturnType<typeof fakeFetch>, i = 0): URL {
  return new URL(f.mock.calls[i]?.[0] as string);
}

describe('resolvePlace', () => {
  it('returns null for blank input without calling fetch', async () => {
    const f = fakeFetch();
    expect(await resolvePlace(f, '   ')).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });

  it('resolves place:<id> through the by-id endpoint', async () => {
    const f = fakeFetch({ byId: raw(4975802, 'Portland', 'US') });
    const place = await resolvePlace(f, ' place:4975802 ');
    expect(place?.id).toBe(4975802);
    expect(urlOf(f).pathname.endsWith('/v1/get')).toBe(true);
    expect(urlOf(f).searchParams.get('id')).toBe('4975802');
  });

  it('treats a non-numeric place: value as free text', async () => {
    const f = fakeFetch({ results: [raw(1, 'abc', 'US')] });
    await resolvePlace(f, 'place:abc');
    expect(urlOf(f).pathname.endsWith('/v1/search')).toBe(true);
    expect(urlOf(f).searchParams.get('name')).toBe('place:abc');
  });

  it('searches a 5-digit input as a US zip only', async () => {
    const f = fakeFetch({ results: [raw(1, 'Portland', 'US')] });
    const place = await resolvePlace(f, '04101');
    expect(place?.id).toBe(1);
    expect(urlOf(f).searchParams.get('name')).toBe('04101');
    expect(urlOf(f).searchParams.get('countryCode')).toBe('US');
    expect(urlOf(f).searchParams.get('count')).toBe('1');
  });

  it('returns null for an unknown zip without a second request', async () => {
    const f = fakeFetch({ results: [] });
    expect(await resolvePlace(f, '00000')).toBeNull();
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('prefers a US match for free text', async () => {
    const f = fakeFetch({ results: [raw(1, 'London', 'GB'), raw(2, 'London', 'US')] });
    expect((await resolvePlace(f, 'London'))?.id).toBe(2);
    expect(urlOf(f).searchParams.get('count')).toBe('10');
    expect(urlOf(f).searchParams.has('countryCode')).toBe(false);
  });

  it('falls back to the first result when there is no US match', async () => {
    const f = fakeFetch({ results: [raw(3, 'Paris', 'FR')] });
    expect((await resolvePlace(f, 'Paris'))?.name).toBe('Paris');
  });

  it('returns null when nothing matches', async () => {
    expect(await resolvePlace(fakeFetch({ results: [] }), 'Nowhereville')).toBeNull();
  });

  it('placeChoiceValue round-trips through resolvePlace', async () => {
    const f = fakeFetch({ byId: raw(4975802, 'Portland', 'US') });
    const place = await resolvePlace(f, 'place:4975802');
    expect(place).not.toBeNull();
    const value = placeChoiceValue(place!);
    expect(value).toBe('place:4975802');
    const again = await resolvePlace(f, value);
    expect(again).toEqual(place);
  });
});
