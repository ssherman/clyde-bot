export type QuoteScope = 'channel' | 'server';

export interface Config {
  discordToken: string;
  quoteEmoji: string;
  quoteScope: QuoteScope;
  dataDir: string;
}

export class ConfigError extends Error {}

function read(env: Record<string, string | undefined>, key: string): string | undefined {
  const value = env[key]?.trim();
  return value ? value : undefined;
}

export function loadConfig(env: Record<string, string | undefined>): Config {
  const discordToken = read(env, 'DISCORD_TOKEN');
  if (!discordToken) {
    throw new ConfigError('DISCORD_TOKEN is required');
  }

  const scope = read(env, 'QUOTE_SCOPE') ?? 'channel';
  if (scope !== 'channel' && scope !== 'server') {
    throw new ConfigError(`QUOTE_SCOPE must be "channel" or "server", got "${scope}"`);
  }

  return {
    discordToken,
    quoteEmoji: read(env, 'QUOTE_EMOJI') ?? '💬',
    quoteScope: scope,
    dataDir: read(env, 'DATA_DIR') ?? './data',
  };
}
