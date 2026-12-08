import { afterEach, describe, expect, it, vi } from 'vitest';
import { placeChoiceValue, resolvePlace, searchPlacesByName } from './resolve.js';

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

/** Fake search answering by the exact `name` searched; unknown names have no results. */
function fakeFetchByName(results: Record<string, unknown[]>) {
  return vi.fn<typeof fetch>((input) => {
    const name = new URL(input as string).searchParams.get('name') ?? '';
    const found = results[name];
    return Promise.resolve(json(found === undefined ? {} : { results: found }));
  });
}

function urlOf(f: ReturnType<typeof fakeFetch>, i = 0): URL {
  return new URL(f.mock.calls[i]?.[0] as string);
}

function searchedNames(f: ReturnType<typeof fakeFetch>): (string | null)[] {
  return f.mock.calls.map((_, i) => urlOf(f, i).searchParams.get('name'));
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

  it('retries "city state" with a comma when the plain search finds nothing', async () => {
    const f = fakeFetchByName({ 'Portland, Maine': [raw(7, 'Portland', 'US')] });
    expect((await resolvePlace(f, 'Portland Maine'))?.id).toBe(7);
    expect(searchedNames(f)).toEqual(['Portland Maine', 'Portland, Maine']);
  });

  it('applies the US preference to retried results', async () => {
    const f = fakeFetchByName({
      'portland, or': [raw(1, 'Portland', 'GB'), raw(2, 'Portland', 'US')],
    });
    expect((await resolvePlace(f, 'portland or'))?.id).toBe(2);
  });

  it('returns null for "city state" when the retry also finds nothing', async () => {
    const f = fakeFetchByName({});
    expect(await resolvePlace(f, 'Nowhere Land')).toBeNull();
    expect(searchedNames(f)).toEqual(['Nowhere Land', 'Nowhere, Land']);
  });

  it('places the comma before a two-word state on a second retry', async () => {
    const f = fakeFetchByName({ 'Concord, New Hampshire': [raw(3, 'Concord', 'US')] });
    expect((await resolvePlace(f, 'Concord New Hampshire'))?.id).toBe(3);
    expect(searchedNames(f)).toEqual([
      'Concord New Hampshire',
      'Concord New, Hampshire',
      'Concord, New Hampshire',
    ]);
  });
});

describe('searchPlacesByName', () => {
  it('does not retry when the first search has results', async () => {
    const f = fakeFetchByName({ 'Portland Maine': [raw(1, 'Portland', 'US')] });
    expect((await searchPlacesByName(f, 'Portland Maine', { count: 10 })).map((p) => p.id)).toEqual(
      [1],
    );
    expect(searchedNames(f)).toEqual(['Portland Maine']);
  });

  it('does not retry when the input already has a comma', async () => {
    const f = fakeFetchByName({});
    expect(await searchPlacesByName(f, 'Portland, Nowhere Land', { count: 10 })).toEqual([]);
    expect(searchedNames(f)).toEqual(['Portland, Nowhere Land']);
  });

  it('does not retry a single word', async () => {
    const f = fakeFetchByName({});
    expect(await searchPlacesByName(f, 'Nowhereville', { count: 10 })).toEqual([]);
    expect(searchedNames(f)).toEqual(['Nowhereville']);
  });

  it('makes at most two extra requests, splitting on any run of spaces', async () => {
    const f = fakeFetchByName({});
    expect(await searchPlacesByName(f, '  a   b  c d  ', { count: 10 })).toEqual([]);
    expect(searchedNames(f)).toEqual(['a   b  c d', 'a b c, d', 'a b, c d']);
  });

  it('passes count through to every request', async () => {
    const f = fakeFetchByName({});
    await searchPlacesByName(f, 'Portland Maine', { count: 3 });
    expect(f.mock.calls.map((_, i) => urlOf(f, i).searchParams.get('count'))).toEqual(['3', '3']);
  });

  describe('with a time budget', () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it('shares timeoutMs across the first search and its retries', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const timeout = vi.spyOn(AbortSignal, 'timeout');
      const f = vi.fn<typeof fetch>(() => {
        vi.setSystemTime(Date.now() + 1000); // each search takes 1 second
        return Promise.resolve(json({}));
      });
      expect(
        await searchPlacesByName(f, 'Concord New Hampshire', { count: 10, timeoutMs: 2500 }),
      ).toEqual([]);
      expect(timeout.mock.calls.map((c) => c[0])).toEqual([2500, 1500, 500]);
    });

    it('stops retrying once the budget is spent', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const f = vi.fn<typeof fetch>(() => {
        vi.setSystemTime(Date.now() + 2500);
        return Promise.resolve(json({}));
      });
      expect(
        await searchPlacesByName(f, 'Concord New Hampshire', { count: 10, timeoutMs: 2500 }),
      ).toEqual([]);
      expect(f).toHaveBeenCalledTimes(1);
    });
  });
});

describe('placeChoiceValue', () => {
  it('round-trips through resolvePlace', async () => {
    const f = fakeFetch({ byId: raw(4975802, 'Portland', 'US') });
    const place = await resolvePlace(f, 'place:4975802');
    expect(place).not.toBeNull();
    const value = placeChoiceValue(place!);
    expect(value).toBe('place:4975802');
    const again = await resolvePlace(f, value);
    expect(again).toEqual(place);
  });
});
