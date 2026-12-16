import type { QuoteScope } from '../../config.js';
import type { Quote, QuoteStore } from './store.js';

export interface QuoteRequest {
  guildId: string;
  scopeChannelId: string;
  userId?: string;
  number?: number;
}

/**
 * Who may see a quote where it was asked for: everyone in that channel, only the person asking, or
 * nobody there.
 */
export type Visibility = 'channel' | 'caller' | 'hidden';

export type Selection =
  | { kind: 'found'; quote: Quote; audience: Exclude<Visibility, 'hidden'> }
  | { kind: 'none'; message: string };

function emptyMessage(scope: QuoteScope, userId: string | undefined): string {
  const where = scope === 'channel' ? 'this channel' : 'this server';
  if (userId !== undefined) return `No quotes from <@${userId}> in ${where} yet.`;
  return scope === 'channel'
    ? 'No quotes saved from this channel yet.'
    : 'No quotes saved in this server yet.';
}

export async function selectQuote(
  store: QuoteStore,
  scope: QuoteScope,
  req: QuoteRequest,
  visibilityOf: (quote: Quote) => Promise<Visibility>,
): Promise<Selection> {
  if (req.number !== undefined) {
    const quote = store.getByNumber(req.guildId, req.number);
    const audience = quote ? await visibilityOf(quote) : 'hidden';
    if (quote && audience !== 'hidden') return { kind: 'found', quote, audience };
    // One answer for both cases, so it doesn't reveal that a hidden quote exists.
    return {
      kind: 'none',
      message: `Quote #${req.number} doesn't exist, or it's from a channel you can't see.`,
    };
  }
  // A random pick must suit everyone who will see the reply. Redrawing without the channels that
  // don't keeps every remaining quote equally likely.
  const excludeChannelIds: string[] = [];
  for (;;) {
    const quote = store.random({
      guildId: req.guildId,
      authorId: req.userId,
      scopeChannelId: scope === 'channel' ? req.scopeChannelId : undefined,
      excludeChannelIds,
    });
    if (!quote) return { kind: 'none', message: emptyMessage(scope, req.userId) };
    if ((await visibilityOf(quote)) === 'channel') {
      return { kind: 'found', quote, audience: 'channel' };
    }
    excludeChannelIds.push(quote.channelId);
  }
}
