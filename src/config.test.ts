import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config.js';

describe('loadConfig', () => {
  it('applies defaults', () => {
    expect(loadConfig({ DISCORD_TOKEN: 't' })).toEqual({
      discordToken: 't',
      quoteEmoji: '💬',
      quoteScope: 'channel',
      dataDir: './data',
      rateLimitActions: 5,
      rateLimitSeconds: 30,
    });
  });

  it('reads overrides', () => {
    const c = loadConfig({
      DISCORD_TOKEN: 't',
      QUOTE_EMOJI: 'quote',
      QUOTE_SCOPE: 'server',
      DATA_DIR: '/data',
    });
    expect(c).toMatchObject({ quoteEmoji: 'quote', quoteScope: 'server', dataDir: '/data' });
  });

  it('rejects a missing or blank token', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
    expect(() => loadConfig({ DISCORD_TOKEN: '  ' })).toThrow(/DISCORD_TOKEN/);
  });

  it('rejects an unknown scope', () => {
    expect(() => loadConfig({ DISCORD_TOKEN: 't', QUOTE_SCOPE: 'global' })).toThrow(/QUOTE_SCOPE/);
  });

  it('treats blank optional values as unset', () => {
    expect(loadConfig({ DISCORD_TOKEN: 't', QUOTE_EMOJI: '' }).quoteEmoji).toBe('💬');
  });

  it('reads the rate limit, where 0 actions turns it off', () => {
    const c = loadConfig({
      DISCORD_TOKEN: 't',
      RATE_LIMIT_ACTIONS: '0',
      RATE_LIMIT_SECONDS: ' 60 ',
    });
    expect(c).toMatchObject({ rateLimitActions: 0, rateLimitSeconds: 60 });
  });

  it.each([
    ['RATE_LIMIT_ACTIONS', '-1'],
    ['RATE_LIMIT_ACTIONS', 'five'],
    ['RATE_LIMIT_SECONDS', '0'],
    ['RATE_LIMIT_SECONDS', '1.5'],
  ])('rejects %s=%s', (key, value) => {
    expect(() => loadConfig({ DISCORD_TOKEN: 't', [key]: value })).toThrow(ConfigError);
    expect(() => loadConfig({ DISCORD_TOKEN: 't', [key]: value })).toThrow(key);
  });
});
