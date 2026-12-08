import { describe, expect, it } from 'vitest';
import {
  compassDirection,
  describeWeatherCode,
  formatTemp,
  formatWeather,
  placeLabel,
} from './format.js';
import type { Forecast, Place } from './openMeteo.js';

const PORTLAND_ME: Place = {
  id: 4975802,
  name: 'Portland',
  admin1: 'Maine',
  country: 'United States',
  countryCode: 'US',
  latitude: 43.65737,
  longitude: -70.2589,
  timezone: 'America/New_York',
};

const FORECAST: Forecast = {
  current: {
    tempF: 38.3,
    feelsLikeF: 28.9,
    weatherCode: 0,
    humidity: 58,
    windMph: 10.9,
    windDirectionDeg: 271,
  },
  days: [
    { date: '2026-12-08', weatherCode: 3, highF: 40.4, lowF: 31.8, precipChance: 0 },
    { date: '2026-12-09', weatherCode: 3, highF: 44.0, lowF: 32.3, precipChance: 4 },
    { date: '2026-12-10', weatherCode: 3, highF: 43.2, lowF: 33.0, precipChance: 9 },
    { date: '2026-12-11', weatherCode: 71, highF: 43.3, lowF: 36.3, precipChance: 27 },
    { date: '2026-12-12', weatherCode: 3, highF: 44.0, lowF: 34.7, precipChance: 8 },
    { date: '2026-12-13', weatherCode: 3, highF: 44.4, lowF: 32.9, precipChance: 1 },
  ],
};

describe('formatTemp', () => {
  it('formats temperatures in both units', () => {
    expect(formatTemp(72)).toBe('72°F (22°C)');
    expect(formatTemp(38.3)).toBe('38°F (4°C)');
    expect(formatTemp(-4)).toBe('-4°F (-20°C)');
  });

  it('never prints negative zero', () => {
    expect(formatTemp(32)).toBe('32°F (0°C)');
    expect(formatTemp(31.9)).toBe('32°F (0°C)');
    expect(formatTemp(-0.2)).toBe('0°F (-18°C)');
  });
});

describe('placeLabel', () => {
  it('labels places', () => {
    expect(placeLabel(PORTLAND_ME)).toBe('Portland, Maine, US');
    expect(placeLabel({ ...PORTLAND_ME, name: 'Singapore', admin1: null, countryCode: 'SG' })).toBe(
      'Singapore, SG',
    );
    expect(placeLabel({ ...PORTLAND_ME, name: 'New York', admin1: 'New York' })).toBe(
      'New York, US',
    );
  });
});

describe('compassDirection', () => {
  it('maps compass directions', () => {
    expect([0, 44, 46, 271, 359].map(compassDirection)).toEqual(['N', 'NE', 'NE', 'W', 'N']);
  });
});

describe('describeWeatherCode', () => {
  it('describes weather codes', () => {
    expect(describeWeatherCode(0)).toBe('Clear');
    expect(describeWeatherCode(71)).toBe('Light snow');
    expect(describeWeatherCode(99)).toBe('Thunderstorm with hail');
    expect(describeWeatherCode(1234)).toBe('Unknown');
  });
});

describe('formatWeather', () => {
  it('formats the full reply', () => {
    const out = formatWeather(PORTLAND_ME, FORECAST);
    expect(out.title).toBe('Weather for Portland, Maine, US');
    expect(out.footer).toBe('Weather data by Open-Meteo.com');
    expect(out.body).toContain('**Now:** 38°F (4°C), feels like 29°F (-2°C) · Clear');
    expect(out.body).toContain('Humidity 58% · Wind 11 mph W');
    expect(out.body).toContain(
      '**Today:** high 40°F (5°C) · low 32°F (0°C) · 0% chance of precipitation',
    );
    expect(out.body).toContain('`Wed` Cloudy · 44°F (7°C) / 32°F (0°C) · 4%');
    expect(out.body).toContain('`Fri` Light snow · 43°F (6°C) / 36°F (2°C) · 27%');
    expect(out.body.split('\n').filter((l) => l.startsWith('`'))).toHaveLength(5);
  });

  it('renders a missing precipitation chance as a dash', () => {
    const fc = structuredClone(FORECAST);
    fc.days[0]!.precipChance = null;
    fc.days[1]!.precipChance = null;
    const { body } = formatWeather(PORTLAND_ME, fc);
    expect(body).toContain('— chance of precipitation');
    expect(body).toContain('`Wed` Cloudy · 44°F (7°C) / 32°F (0°C) · —');
  });
});
