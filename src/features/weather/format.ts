import type { Forecast, Place } from './openMeteo.js';

export const ATTRIBUTION = 'Weather data by Open-Meteo.com';

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

const WEATHER_CODES: Record<number, string> = {
  0: 'Clear',
  1: 'Mostly clear',
  2: 'Partly cloudy',
  3: 'Cloudy',
  45: 'Fog',
  48: 'Fog',
  51: 'Drizzle',
  53: 'Drizzle',
  55: 'Drizzle',
  56: 'Freezing drizzle',
  57: 'Freezing drizzle',
  61: 'Light rain',
  63: 'Rain',
  65: 'Heavy rain',
  66: 'Freezing rain',
  67: 'Freezing rain',
  71: 'Light snow',
  73: 'Snow',
  75: 'Heavy snow',
  77: 'Snow grains',
  80: 'Rain showers',
  81: 'Rain showers',
  82: 'Heavy rain showers',
  85: 'Snow showers',
  86: 'Snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with hail',
  99: 'Thunderstorm with hail',
};

const weekdayFormat = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' });

/** Math.round that never returns negative zero. */
function round(n: number): number {
  return Math.round(n) + 0;
}

function whole(f: number): string {
  return `${round(f)}°F`;
}

export function formatTemp(f: number): string {
  // Trim float noise so exact halves (38.3°F = 3.5°C) round up as expected.
  const c = Math.round((((f - 32) * 5) / 9) * 1e6) / 1e6;
  return `${round(f)}°F (${round(c)}°C)`;
}

export function placeLabel(place: Place): string {
  const parts = [place.name];
  if (place.admin1 !== null && place.admin1 !== place.name) parts.push(place.admin1);
  parts.push(place.countryCode);
  return parts.join(', ');
}

export function compassDirection(deg: number): string {
  const index = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return COMPASS[index] ?? 'N';
}

export function describeWeatherCode(code: number): string {
  return WEATHER_CODES[code] ?? 'Unknown';
}

function chance(value: number | null): string {
  return value === null ? '—' : `${round(value)}%`;
}

function weekday(date: string): string {
  return weekdayFormat.format(new Date(`${date}T00:00:00Z`));
}

export function formatWeather(
  place: Place,
  forecast: Forecast,
): { title: string; body: string; footer: string } {
  const { current, days } = forecast;
  const lines = [
    `**Now:** ${formatTemp(current.tempF)}, feels like ${formatTemp(current.feelsLikeF)} · ${describeWeatherCode(current.weatherCode)}`,
    `Humidity ${round(current.humidity)}% · Wind ${round(current.windMph)} mph ${compassDirection(current.windDirectionDeg)}`,
  ];
  const today = days[0];
  if (today) {
    lines.push(
      `**Today:** high ${formatTemp(today.highF)} · low ${formatTemp(today.lowF)} · ${chance(today.precipChance)} chance of precipitation`,
    );
  }
  const upcoming = days.slice(1, 6);
  if (upcoming.length > 0) {
    lines.push('');
    for (const d of upcoming) {
      lines.push(
        `\`${weekday(d.date)}\` ${describeWeatherCode(d.weatherCode)} · ${whole(d.highF)} / ${whole(d.lowF)} · ${chance(d.precipChance)}`,
      );
    }
  }
  return { title: `Weather for ${placeLabel(place)}`, body: lines.join('\n'), footer: ATTRIBUTION };
}
