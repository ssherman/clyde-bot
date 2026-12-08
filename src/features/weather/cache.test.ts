import { describe, expect, it } from 'vitest';
import { createTtlCache } from './cache.js';

describe('createTtlCache', () => {
  it('returns a value before the TTL and undefined at or after it', () => {
    let t = 1000;
    const cache = createTtlCache<string>(100, () => t);
    expect(cache.get('a')).toBeUndefined();
    cache.set('a', 'x');
    t = 1099;
    expect(cache.get('a')).toBe('x');
    t = 1100;
    expect(cache.get('a')).toBeUndefined();
  });

  it('overwrites and re-times a key on set', () => {
    let t = 0;
    const cache = createTtlCache<string>(100, () => t);
    cache.set('a', 'one');
    t = 90;
    cache.set('a', 'two');
    t = 150;
    expect(cache.get('a')).toBe('two');
    t = 190;
    expect(cache.get('a')).toBeUndefined();
  });
});
