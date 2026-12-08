import type { FetchFn } from '../../core/http.js';

export interface Place {
  id: number;
  name: string;
  admin1: string | null;
  country: string | null;
  countryCode: string;
  latitude: number;
  longitude: number;
  timezone: string;
}

export interface DayForecast {
  date: string;
  weatherCode: number;
  highF: number;
  lowF: number;
  precipChance: number | null;
}

export interface Forecast {
  current: {
    tempF: number;
    feelsLikeF: number;
    weatherCode: number;
    humidity: number;
    windMph: number;
    windDirectionDeg: number;
  };
  /** Index 0 is today in the place's timezone, then the next 5 days. */
  days: DayForecast[];
}

export class WeatherServiceError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'WeatherServiceError';
  }
}

const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_COUNT = 10;

async function request(
  fetchFn: FetchFn,
  url: URL,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<Response> {
  try {
    return await fetchFn(url.toString(), { signal: AbortSignal.timeout(timeoutMs) });
  } catch (cause) {
    throw new WeatherServiceError('Open-Meteo request failed', { cause });
  }
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await res.json();
  } catch (cause) {
    throw new WeatherServiceError('Open-Meteo returned invalid JSON', { cause });
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new WeatherServiceError('Open-Meteo returned an unexpected body');
  }
  return body as Record<string, unknown>;
}

function bad(what: string): WeatherServiceError {
  return new WeatherServiceError(`Open-Meteo response is missing or invalid: ${what}`);
}

function num(obj: Record<string, unknown>, key: string): number {
  const v = obj[key];
  if (typeof v !== 'number' || !Number.isFinite(v)) throw bad(key);
  return v;
}

function str(obj: Record<string, unknown>, key: string): string {
  const v = obj[key];
  if (typeof v !== 'string') throw bad(key);
  return v;
}

function optStr(obj: Record<string, unknown>, key: string): string | null {
  const v = obj[key];
  return typeof v === 'string' ? v : null;
}

function record(v: unknown, what: string): Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw bad(what);
  return v as Record<string, unknown>;
}

function array(obj: Record<string, unknown>, key: string): unknown[] {
  const v = obj[key];
  if (!Array.isArray(v)) throw bad(key);
  return v as unknown[];
}

function toPlace(raw: unknown): Place {
  const r = record(raw, 'place');
  return {
    id: num(r, 'id'),
    name: str(r, 'name'),
    admin1: optStr(r, 'admin1'),
    country: optStr(r, 'country'),
    countryCode: str(r, 'country_code'),
    latitude: num(r, 'latitude'),
    longitude: num(r, 'longitude'),
    timezone: str(r, 'timezone'),
  };
}

export interface SearchOptions {
  count?: number;
  countryCode?: string;
  /** Request timeout in milliseconds. Default 5000. */
  timeoutMs?: number;
}

/** Rows that cannot be mapped to a Place are skipped; a malformed response still throws. */
export async function searchPlaces(
  fetchFn: FetchFn,
  query: string,
  opts: SearchOptions = {},
): Promise<Place[]> {
  const url = new URL(`${GEOCODING_URL}/search`);
  url.searchParams.set('name', query);
  url.searchParams.set('count', String(opts.count ?? DEFAULT_COUNT));
  url.searchParams.set('language', 'en');
  url.searchParams.set('format', 'json');
  if (opts.countryCode) url.searchParams.set('countryCode', opts.countryCode);

  const res = await request(fetchFn, url, opts.timeoutMs);
  if (!res.ok) throw new WeatherServiceError(`Geocoding search failed with HTTP ${res.status}`);
  const body = await readJson(res);
  if (body['results'] === undefined) return [];
  if (!Array.isArray(body['results'])) throw bad('results');
  const places: Place[] = [];
  for (const row of body['results'] as unknown[]) {
    try {
      places.push(toPlace(row));
    } catch (error) {
      if (!(error instanceof WeatherServiceError)) throw error;
    }
  }
  return places;
}

export async function getPlaceById(fetchFn: FetchFn, id: number): Promise<Place | null> {
  const url = new URL(`${GEOCODING_URL}/get`);
  url.searchParams.set('id', String(id));

  const res = await request(fetchFn, url);
  // Open-Meteo answers an unknown id with 400.
  if (res.status === 400 || res.status === 404) return null;
  if (!res.ok) throw new WeatherServiceError(`Place lookup failed with HTTP ${res.status}`);
  return toPlace(await readJson(res));
}

export async function fetchForecast(
  fetchFn: FetchFn,
  place: Pick<Place, 'latitude' | 'longitude' | 'timezone'>,
): Promise<Forecast> {
  const url = new URL(FORECAST_URL);
  url.searchParams.set('latitude', String(place.latitude));
  url.searchParams.set('longitude', String(place.longitude));
  url.searchParams.set('timezone', place.timezone);
  url.searchParams.set(
    'current',
    'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m',
  );
  url.searchParams.set(
    'daily',
    'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
  );
  url.searchParams.set('temperature_unit', 'fahrenheit');
  url.searchParams.set('wind_speed_unit', 'mph');
  url.searchParams.set('forecast_days', '6');

  const res = await request(fetchFn, url);
  if (!res.ok) throw new WeatherServiceError(`Forecast request failed with HTTP ${res.status}`);
  const body = await readJson(res);

  const cur = record(body['current'], 'current');
  const daily = record(body['daily'], 'daily');
  const time = array(daily, 'time');
  const codes = array(daily, 'weather_code');
  const highs = array(daily, 'temperature_2m_max');
  const lows = array(daily, 'temperature_2m_min');
  const precip = array(daily, 'precipitation_probability_max');

  const days = time.map((date, i): DayForecast => {
    const code = codes[i];
    const high = highs[i];
    const low = lows[i];
    const chance = precip[i];
    if (typeof date !== 'string') throw bad('daily.time');
    if (typeof code !== 'number') throw bad('daily.weather_code');
    if (typeof high !== 'number') throw bad('daily.temperature_2m_max');
    if (typeof low !== 'number') throw bad('daily.temperature_2m_min');
    return {
      date,
      weatherCode: code,
      highF: high,
      lowF: low,
      precipChance: typeof chance === 'number' ? chance : null,
    };
  });
  if (days.length === 0) throw bad('daily.time');

  return {
    current: {
      tempF: num(cur, 'temperature_2m'),
      feelsLikeF: num(cur, 'apparent_temperature'),
      weatherCode: num(cur, 'weather_code'),
      humidity: num(cur, 'relative_humidity_2m'),
      windMph: num(cur, 'wind_speed_10m'),
      windDirectionDeg: num(cur, 'wind_direction_10m'),
    },
    days,
  };
}
