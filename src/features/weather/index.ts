import type { Feature } from '../../core/feature.js';
import { createTtlCache } from './cache.js';
import { CACHE_TTL_MS, createWeatherCommand } from './command.js';
import type { Forecast } from './openMeteo.js';

export const weatherFeature: Feature = {
  name: 'weather',
  commands: [createWeatherCommand(createTtlCache<Forecast>(CACHE_TTL_MS))],
};
