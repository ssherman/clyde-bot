import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../../db/database.js';
import type { QuoteScope } from '../../config.js';
import { selectQuote } from './select.js';
import { createQuoteStore, type NewQuote, type QuoteStore } from './store.js';

let counter = 0;
function q(overrides: Partial<NewQuote>): NewQuote {
  counter += 1;
  return {
    guildId: 'g',
    channelId: 'c1',
    scopeChannelId: 'c1',
    messageId: `m${counter}`,
    authorId: 'u1',
    authorName: 'Alice',
    content: `text ${counter}`,
    messageTimestamp: 1_700_000_000_000,
    savedById: 's',
    savedAt: 1_700_000_100_000,
    attachments: [],
    ...overrides,
  };
}

describe('selectQuote', () => {
  let store: QuoteStore;

  beforeEach(() => {
    store = createQuoteStore(openDatabase(':memory:'));
    store.save(q({ channelId: 'c1', scopeChannelId: 'c1', authorId: 'u1' }));
    store.save(q({ channelId: 'c2', scopeChannelId: 'c2', authorId: 'u2' }));
  });

  it('returns a specific quote by number from any channel in channel scope', () => {
    expect(
      selectQuote(store, 'channel', { guildId: 'g', scopeChannelId: 'c1', number: 2 }),
    ).toMatchObject({ kind: 'found', quote: { number: 2 } });
  });

  it('prefers id over user', () => {
    expect(
      selectQuote(store, 'server', { guildId: 'g', scopeChannelId: 'c1', number: 1, userId: 'u2' }),
    ).toMatchObject({ kind: 'found', quote: { number: 1 } });
  });

  it('reports an unknown number', () => {
    expect(
      selectQuote(store, 'server', { guildId: 'g', scopeChannelId: 'c1', number: 999 }),
    ).toEqual({ kind: 'none', message: "Quote #999 doesn't exist." });
  });

  it('limits random picks to the channel in channel scope', () => {
    for (let i = 0; i < 20; i++) {
      expect(selectQuote(store, 'channel', { guildId: 'g', scopeChannelId: 'c1' })).toMatchObject({
        kind: 'found',
        quote: { number: 1 },
      });
    }
  });

  it('picks across channels in server scope', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 100; i++) {
      const r = selectQuote(store, 'server', { guildId: 'g', scopeChannelId: 'c1' });
      if (r.kind === 'found') seen.add(r.quote.number);
    }
    expect([...seen].sort()).toEqual([1, 2]);
  });

  it('filters by user within the scope', () => {
    expect(
      selectQuote(store, 'channel', { guildId: 'g', scopeChannelId: 'c1', userId: 'u2' }).kind,
    ).toBe('none');
    expect(
      selectQuote(store, 'server', { guildId: 'g', scopeChannelId: 'c1', userId: 'u2' }),
    ).toMatchObject({ kind: 'found', quote: { number: 2 } });
  });

  it('words the empty cases', () => {
    const r = (scope: QuoteScope, userId?: string) =>
      (
        selectQuote(store, scope, { guildId: 'empty', scopeChannelId: 'c9', userId }) as {
          message: string;
        }
      ).message;
    expect(r('channel')).toBe('No quotes saved from this channel yet.');
    expect(r('server')).toBe('No quotes saved in this server yet.');
    expect(r('channel', '42')).toBe('No quotes from <@42> in this channel yet.');
    expect(r('server', '42')).toBe('No quotes from <@42> in this server yet.');
  });
});
