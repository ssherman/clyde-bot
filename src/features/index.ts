import type { Feature } from '../core/feature.js';
import { weatherFeature } from './weather/index.js';

export const features: Feature[] = [weatherFeature];
