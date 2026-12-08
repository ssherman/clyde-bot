import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../../db/database.js';
import { createQuoteStore, type NewQuote, type QuoteStore } from './store.js';

let counter = 0;
function q(overrides: Partial<NewQuote> = {}): NewQuote {
  counter += 1;
  return {
    guildId: 'A',
    channelId: 'c1',
    scopeChannelId: 'c1',
    messageId: `msg-${counter}`,
    authorId: 'u1',
    authorName: 'Alice',
    content: `hello ${counter}`,
    messageTimestamp: 1_700_000_000_000 + counter,
    savedById: 'u9',
    savedAt: 1_700_000_100_000 + counter,
    attachments: [],
    ...overrides,
  };
}

describe('quote store', () => {
  let store: QuoteStore;
  let db: ReturnType<typeof openDatabase>;

  beforeEach(() => {
    db = openDatabase(':memory:');
    store = createQuoteStore(db);
  });

  it('numbers quotes per guild from 1', () => {
    expect(store.save(q({ guildId: 'A' }))!.number).toBe(1);
    expect(store.save(q({ guildId: 'A' }))!.number).toBe(2);
    expect(store.save(q({ guildId: 'B' }))!.number).toBe(1);
  });

  it('round-trips every field and attachment order', () => {
    const input = q({
      attachments: [
        {
          kind: 'image',
          filename: 'a.png',
          contentType: 'image/png',
          size: 123,
          storedPath: 'A/1/0.png',
        },
        { kind: 'file', filename: 'b.pdf', contentType: null, size: 456, storedPath: null },
      ],
    });
    const saved = store.save(input)!;
    const fetched = store.getByNumber('A', saved.number);
    expect(fetched).toEqual(saved);
    expect(fetched).toEqual({
      ...input,
      id: saved.id,
      number: 1,
      attachments: [
        { ...input.attachments[0], position: 0 },
        { ...input.attachments[1], position: 1 },
      ],
    });
  });

  it('returns null for a second save of the same message and does not burn a number', () => {
    store.save(q({ guildId: 'A', messageId: 'm1' }));
    expect(store.save(q({ guildId: 'A', messageId: 'm1' }))).toBeNull();
    expect(store.save(q({ guildId: 'A', messageId: 'm2' }))!.number).toBe(2);
  });

  it('never reuses a number after removal', () => {
    store.save(q({ guildId: 'A' }));
    store.save(q({ guildId: 'A' }));
    expect(store.remove('A', 2)!.number).toBe(2);
    expect(store.getByNumber('A', 2)).toBeNull();
    expect(store.save(q({ guildId: 'A' }))!.number).toBe(3);
  });

  it('remove deletes attachment rows and returns null for an unknown number', () => {
    const saved = store.save(
      q({
        attachments: [
          {
            kind: 'image',
            filename: 'a.png',
            contentType: 'image/png',
            size: 1,
            storedPath: 'x.png',
          },
          {
            kind: 'image',
            filename: 'b.png',
            contentType: 'image/png',
            size: 2,
            storedPath: 'y.png',
          },
        ],
      }),
    )!;
    const removed = store.remove('A', 1)!;
    expect(removed).toEqual(saved);
    expect(removed.attachments).toHaveLength(2);
    const left = db.prepare('SELECT COUNT(*) AS n FROM quote_attachments').get() as { n: number };
    expect(left.n).toBe(0);
    expect(store.findByMessageId(saved.messageId)).toBeNull();
    expect(store.remove('A', 1)).toBeNull();
    expect(store.remove('A', 99)).toBeNull();
  });

  it('getByNumber does not cross guilds', () => {
    store.save(q({ guildId: 'A' }));
    expect(store.getByNumber('B', 1)).toBeNull();
    expect(store.getByNumber('A', 1)).not.toBeNull();
  });

  it('remove does not cross guilds', () => {
    store.save(q({ guildId: 'A' }));
    expect(store.remove('B', 1)).toBeNull();
    expect(store.getByNumber('A', 1)).not.toBeNull();
  });

  it('random respects guild, scope channel and author filters', () => {
    store.save(q({ guildId: 'A', scopeChannelId: 'c1', authorId: 'u1' }));
    store.save(q({ guildId: 'A', scopeChannelId: 'c2', authorId: 'u2' }));
    store.save(q({ guildId: 'B', scopeChannelId: 'c1', authorId: 'u1' }));
    for (let i = 0; i < 20; i++) {
      expect(store.random({ guildId: 'A', scopeChannelId: 'c1' })!.number).toBe(1);
      expect(store.random({ guildId: 'A', authorId: 'u2' })!.number).toBe(2);
      expect(store.random({ guildId: 'A', scopeChannelId: 'c1', authorId: 'u2' })).toBeNull();
      expect(store.random({ guildId: 'C' })).toBeNull();
      expect(store.random({ guildId: 'B' })!.guildId).toBe('B');
    }
  });

  it('random reaches every quote in scope', () => {
    for (let i = 0; i < 3; i++) store.save(q({ guildId: 'A' }));
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) seen.add(store.random({ guildId: 'A' })!.number);
    expect([...seen].sort()).toEqual([1, 2, 3]);
  });

  it('random returns attachments in order', () => {
    store.save(
      q({
        attachments: [
          { kind: 'file', filename: 'z', contentType: null, size: 1, storedPath: null },
          { kind: 'image', filename: 'y', contentType: 'image/png', size: 2, storedPath: 'p' },
        ],
      }),
    );
    expect(store.random({ guildId: 'A' })!.attachments.map((a) => a.filename)).toEqual(['z', 'y']);
  });

  it('findByMessageId returns the quote or null', () => {
    const saved = store.save(q({ messageId: 'find-me' }))!;
    expect(store.findByMessageId('find-me')).toEqual(saved);
    expect(store.findByMessageId('nope')).toBeNull();
  });
});
