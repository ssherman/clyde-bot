import type { FetchFn } from '../../core/http.js';
import { getPlaceById, searchPlaces, type Place } from './openMeteo.js';

export const PLACE_VALUE_PREFIX = 'place:';

const PLACE_VALUE = /^place:(\d+)$/;
const US_ZIP = /^\d{5}$/;

export function placeChoiceValue(place: Place): string {
  return `${PLACE_VALUE_PREFIX}${place.id}`;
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

  const results = await searchPlaces(fetchFn, q, { count: 10 });
  return results.find((p) => p.countryCode === 'US') ?? results[0] ?? null;
}
