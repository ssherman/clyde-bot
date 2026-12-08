import type { FetchFn } from '../../core/http.js';
import { getPlaceById, searchPlaces, type Place } from './openMeteo.js';

export const PLACE_VALUE_PREFIX = 'place:';

const PLACE_VALUE = /^place:(\d+)$/;
const US_ZIP = /^\d{5}$/;

export function placeChoiceValue(place: Place): string {
  return `${PLACE_VALUE_PREFIX}${place.id}`;
}

/**
 * Names to retry when a search without a comma finds nothing: a comma before the last word
 * ("Portland, Maine"), then, with at least three words, before the last two ("Concord, New
 * Hampshire"). Open-Meteo finds "Portland, Maine" but not "Portland Maine".
 */
function commaRetries(query: string): string[] {
  if (query.includes(',')) return [];
  const words = query.split(/\s+/);
  const retries: string[] = [];
  for (const stateWords of [1, 2]) {
    if (words.length <= stateWords) break;
    const city = words.slice(0, -stateWords).join(' ');
    retries.push(`${city}, ${words.slice(-stateWords).join(' ')}`);
  }
  return retries;
}

/**
 * Searches places by free text, retrying "city state" with a comma when nothing matches (at most
 * two extra requests). With `timeoutMs`, that time is shared by all the requests and no retry
 * starts once it is spent; without it, each request has the default timeout.
 */
export async function searchPlacesByName(
  fetchFn: FetchFn,
  query: string,
  opts: { count: number; timeoutMs?: number },
): Promise<Place[]> {
  const name = query.trim();
  const deadline = opts.timeoutMs === undefined ? undefined : Date.now() + opts.timeoutMs;
  for (const attempt of [name, ...commaRetries(name)]) {
    const timeoutMs = deadline === undefined ? undefined : deadline - Date.now();
    if (timeoutMs !== undefined && timeoutMs <= 0) break;
    const places = await searchPlaces(fetchFn, attempt, { count: opts.count, timeoutMs });
    if (places.length > 0) return places;
  }
  return [];
}

export async function resolvePlace(fetchFn: FetchFn, input: string): Promise<Place | null> {
  const q = input.trim();
  if (q === '') return null;

  const byId = PLACE_VALUE.exec(q);
  if (byId?.[1]) return getPlaceById(fetchFn, Number(byId[1]));

  if (US_ZIP.test(q)) {
    const results = await searchPlaces(fetchFn, q, { count: 1, countryCode: 'US' });
    return results[0] ?? null;
  }

  const results = await searchPlacesByName(fetchFn, q, { count: 10 });
  return results.find((p) => p.countryCode === 'US') ?? results[0] ?? null;
}
