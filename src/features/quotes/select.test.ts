import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../../db/database.js';
import type { QuoteScope } from '../../config.js';
import { selectQuote, type Visibility } from './select.js';
import { createQuoteStore, type NewQuote, type Quote, type QuoteStore } from './store.js';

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

const open = () => Promise.resolve<Visibility>('channel');
/** Visibility by source channel; channels not listed are open to everyone. */
const byChannel = (map: Record<string, Visibility>) => (quote: Quote) =>
  Promise.resolve(map[quote.channelId] ?? 'channel');

describe('selectQuote', () => {
  let store: QuoteStore;

  beforeEach(() => {
    store = createQuoteStore(openDatabase(':memory:'));
    store.save(q({ channelId: 'c1', scopeChannelId: 'c1', authorId: 'u1' }));
    store.save(q({ channelId: 'c2', scopeChannelId: 'c2', authorId: 'u2' }));
  });

  it('returns a quote by number from another channel the whole channel can read', async () => {
    expect(
      await selectQuote(
        store,
        'channel',
        { guildId: 'g', scopeChannelId: 'c1', number: 2 },
        byChannel({ c2: 'channel' }),
      ),
    ).toMatchObject({ kind: 'found', audience: 'channel', quote: { number: 2 } });
  });

  it('returns a quote by number privately when only the caller can read its channel', async () => {
    expect(
      await selectQuote(
        store,
        'channel',
        { guildId: 'g', scopeChannelId: 'c1', number: 2 },
        byChannel({ c2: 'caller' }),
      ),
    ).toMatchObject({ kind: 'found', audience: 'caller', quote: { number: 2 } });
  });

  it('answers the same for a hidden quote as for a missing one', async () => {
    const ask = (number: number) =>
      selectQuote(
        store,
        'server',
        { guildId: 'g', scopeChannelId: 'c1', number },
        byChannel({ c2: 'hidden' }),
      );
    expect(await ask(2)).toEqual({
      kind: 'none',
      message: "Quote #2 doesn't exist, or it's from a channel you can't see.",
    });
    expect(await ask(999)).toEqual({
      kind: 'none',
      message: "Quote #999 doesn't exist, or it's from a channel you can't see.",
    });
  });

  it('prefers id over user', async () => {
    expect(
      await selectQuote(
        store,
        'server',
        { guildId: 'g', scopeChannelId: 'c1', number: 1, userId: 'u2' },
        open,
      ),
    ).toMatchObject({ kind: 'found', quote: { number: 1 } });
  });

  it('limits random picks to the channel in channel scope', async () => {
    for (let i = 0; i < 20; i++) {
      expect(
        await selectQuote(store, 'channel', { guildId: 'g', scopeChannelId: 'c1' }, open),
      ).toMatchObject({ kind: 'found', quote: { number: 1 } });
    }
  });

  it('picks across channels in server scope', async () => {
    const seen = new Set<number>();
    for (let i = 0; i < 100; i++) {
      const r = await selectQuote(store, 'server', { guildId: 'g', scopeChannelId: 'c1' }, open);
      if (r.kind === 'found') seen.add(r.quote.number);
    }
    expect([...seen].sort()).toEqual([1, 2]);
  });

  it.each(['hidden', 'caller'] as const)(
    'never picks a %s quote at random, in either scope',
    async (visibility) => {
      // A private thread under c1: in scope there, but not for everyone in c1.
      for (let i = 0; i < 5; i++) store.save(q({ channelId: 't1', scopeChannelId: 'c1' }));
      const check = byChannel({ t1: visibility, c2: visibility });
      for (const scope of ['channel', 'server'] as const) {
        for (let i = 0; i < 30; i++) {
          expect(
            await selectQuote(store, scope, { guildId: 'g', scopeChannelId: 'c1' }, check),
          ).toMatchObject({ kind: 'found', audience: 'channel', quote: { number: 1 } });
        }
      }
    },
  );

  it('reports no quotes when every match is hidden', async () => {
    expect(
      await selectQuote(
        store,
        'channel',
        { guildId: 'g', scopeChannelId: 'c2' },
        byChannel({ c2: 'hidden' }),
      ),
    ).toEqual({ kind: 'none', message: 'No quotes saved from this channel yet.' });
  });

  it('filters by user within the scope', async () => {
    const req = { guildId: 'g', scopeChannelId: 'c1', userId: 'u2' };
    expect((await selectQuote(store, 'channel', req, open)).kind).toBe('none');
    expect(await selectQuote(store, 'server', req, open)).toMatchObject({
      kind: 'found',
      quote: { number: 2 },
    });
  });

  it('words the empty cases', async () => {
    const r = async (scope: QuoteScope, userId?: string) =>
      (
        (await selectQuote(
          store,
          scope,
          { guildId: 'empty', scopeChannelId: 'c9', userId },
          open,
        )) as { message: string }
      ).message;
    expect(await r('channel')).toBe('No quotes saved from this channel yet.');
    expect(await r('server')).toBe('No quotes saved in this server yet.');
    expect(await r('channel', '42')).toBe('No quotes from <@42> in this channel yet.');
    expect(await r('server', '42')).toBe('No quotes from <@42> in this server yet.');
  });
});
