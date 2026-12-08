import type { Feature } from '../core/feature.js';
import { quotesFeature } from './quotes/index.js';
import { weatherFeature } from './weather/index.js';

export const features: Feature[] = [weatherFeature, quotesFeature];
