export type QuoteScope = 'channel' | 'server';

export interface Config {
  discordToken: string;
  quoteEmoji: string;
  quoteScope: QuoteScope;
  dataDir: string;
  /** Actions each user may take per `rateLimitSeconds`; 0 means no limit. */
  rateLimitActions: number;
  rateLimitSeconds: number;
}

export class ConfigError extends Error {}

function read(env: Record<string, string | undefined>, key: string): string | undefined {
  const value = env[key]?.trim();
  return value ? value : undefined;
}

function readWhole(
  env: Record<string, string | undefined>,
  key: string,
  fallback: number,
  min: number,
): number {
  const value = read(env, key);
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value) || Number(value) < min) {
    throw new ConfigError(`${key} must be a whole number of at least ${min}, got "${value}"`);
  }
  return Number(value);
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
    rateLimitActions: readWhole(env, 'RATE_LIMIT_ACTIONS', 5, 0),
    rateLimitSeconds: readWhole(env, 'RATE_LIMIT_SECONDS', 30, 1),
  };
}
