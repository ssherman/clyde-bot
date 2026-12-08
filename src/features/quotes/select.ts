import type { QuoteScope } from '../../config.js';
import type { Quote, QuoteStore } from './store.js';

export interface QuoteRequest {
  guildId: string;
  scopeChannelId: string;
  userId?: string;
  number?: number;
}

export type Selection = { kind: 'found'; quote: Quote } | { kind: 'none'; message: string };

function emptyMessage(scope: QuoteScope, userId: string | undefined): string {
  const where = scope === 'channel' ? 'this channel' : 'this server';
  if (userId !== undefined) return `No quotes from <@${userId}> in ${where} yet.`;
  return scope === 'channel'
    ? 'No quotes saved from this channel yet.'
    : 'No quotes saved in this server yet.';
}

export function selectQuote(store: QuoteStore, scope: QuoteScope, req: QuoteRequest): Selection {
  if (req.number !== undefined) {
    const quote = store.getByNumber(req.guildId, req.number);
    return quote
      ? { kind: 'found', quote }
      : { kind: 'none', message: `Quote #${req.number} doesn't exist.` };
  }
  const quote = store.random({
    guildId: req.guildId,
    authorId: req.userId,
    scopeChannelId: scope === 'channel' ? req.scopeChannelId : undefined,
  });
  return quote
    ? { kind: 'found', quote }
    : { kind: 'none', message: emptyMessage(scope, req.userId) };
}
