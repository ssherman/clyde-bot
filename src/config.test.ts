import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config.js';

describe('loadConfig', () => {
  it('applies defaults', () => {
    expect(loadConfig({ DISCORD_TOKEN: 't' })).toEqual({
      discordToken: 't',
      quoteEmoji: '💬',
      quoteScope: 'channel',
      dataDir: './data',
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
});
