import { describe, expect, it } from 'vitest';
import { collectCommandData } from './client.js';
import type { Feature } from './feature.js';

function feature(name: string, ...commandNames: string[]): Feature {
  return {
    name,
    commands: commandNames.map((commandName) => ({
      data: { name: commandName, description: commandName },
      execute: () => Promise.resolve(),
    })),
  };
}

describe('collectCommandData', () => {
  it('returns every command definition across features', () => {
    const data = collectCommandData([feature('a', 'one', 'two'), feature('b', 'three')]);
    expect(data.map((d) => d.name)).toEqual(['one', 'two', 'three']);
  });

  it('returns an empty list when there are no features', () => {
    expect(collectCommandData([])).toEqual([]);
  });

  it('throws when two commands share a name', () => {
    expect(() => collectCommandData([feature('a', 'dup'), feature('b', 'dup')])).toThrow(/dup/);
  });
});
