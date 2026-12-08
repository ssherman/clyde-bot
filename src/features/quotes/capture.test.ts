import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDatabase } from '../../db/database.js';
import {
  createQuoteCapturer,
  matchesQuoteEmoji,
  resolveScopeChannelId,
  savedReplyOptions,
  type CaptureResult,
  type QuotableMessage,
} from './capture.js';
import { createQuoteStore, type QuoteStore } from './store.js';

let dataDir: string;
let store: QuoteStore;
beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'clyde-cap-'));
  store = createQuoteStore(openDatabase(':memory:'));
});
afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

function msg(over: Partial<QuotableMessage> = {}): QuotableMessage {
  return {
    id: '500',
    guildId: '100',
    channelId: 'thread1',
    scopeChannelId: 'chan1',
    authorId: 'a1',
    authorName: 'Alice',
    authorIsBot: false,
    content: 'hello world',
    createdTimestamp: 1_700_000_000_000,
    files: [],
    ...over,
  };
}

const png = (url = 'https://cdn.test/a.png') => ({
  url,
  filename: 'a.png',
  contentType: 'image/png',
  size: 3,
});

function fakeFetch(failUrls: string[] = []) {
  return vi.fn((input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (failUrls.includes(url)) return Promise.resolve(new Response('no', { status: 404 }));
    return Promise.resolve(new Response(new Uint8Array([1, 2, 3])));
  });
}

function capturer(fetchFn = fakeFetch(), s: QuoteStore = store) {
  return createQuoteCapturer({ store: s, fetch: fetchFn, dataDir, now: () => 42 });
}

describe('matchesQuoteEmoji', () => {
  it('matches standard emoji regardless of the variation selector', () => {
    expect(matchesQuoteEmoji('💬', { id: null, name: '💬' })).toBe(true);
    expect(matchesQuoteEmoji('💬', { id: null, name: '💬️' })).toBe(true);
    expect(matchesQuoteEmoji('🗨️', { id: null, name: '🗨' })).toBe(true);
    expect(matchesQuoteEmoji('💬', { id: null, name: '⭐' })).toBe(false);
    expect(matchesQuoteEmoji('💬', { id: null, name: null })).toBe(false);
  });
  it('matches custom emotes by name in any written form', () => {
    const emote = { id: '123', name: 'Quote' };
    for (const c of ['quote', ':quote:', 'QUOTE', '<:quote:999>', '<a:quote:999>']) {
      expect(matchesQuoteEmoji(c, emote)).toBe(true);
    }
    expect(matchesQuoteEmoji('quoted', emote)).toBe(false);
    expect(matchesQuoteEmoji('💬', emote)).toBe(false);
    expect(matchesQuoteEmoji(':quote:', { id: null, name: 'quote' })).toBe(false);
  });
});

describe('resolveScopeChannelId', () => {
  it('uses the parent for threads, falling back to the thread id', () => {
    expect(resolveScopeChannelId({ id: 't', parentId: 'p', isThread: () => true })).toBe('p');
    expect(resolveScopeChannelId({ id: 't', parentId: null, isThread: () => true })).toBe('t');
    expect(resolveScopeChannelId({ id: 't', isThread: () => true })).toBe('t');
  });
  it('uses the channel id otherwise', () => {
    expect(resolveScopeChannelId({ id: 'c', parentId: 'cat', isThread: () => false })).toBe('c');
  });
});

describe('createQuoteCapturer', () => {
  it('saves a text message with every field mapped', async () => {
    const result = await capturer()(msg(), 'saver');
    expect(result.status).toBe('saved');
    if (result.status !== 'saved') return;
    expect(result.failedImages).toBe(0);
    expect(result.quote).toMatchObject({
      number: 1,
      guildId: '100',
      channelId: 'thread1',
      scopeChannelId: 'chan1',
      messageId: '500',
      authorId: 'a1',
      authorName: 'Alice',
      content: 'hello world',
      messageTimestamp: 1_700_000_000_000,
      savedById: 'saver',
      savedAt: 42,
      attachments: [],
    });
    expect(store.findByMessageId('500')?.number).toBe(1);
  });

  it('saves an image-only message', async () => {
    const result = await capturer()(msg({ content: '', files: [png()] }), 'u');
    expect(result.status).toBe('saved');
    if (result.status !== 'saved') return;
    expect(result.quote.attachments).toHaveLength(1);
    const path = result.quote.attachments[0]?.storedPath;
    expect(path).toBe('attachments/100/500/0.png');
    expect(await readdir(join(dataDir, 'attachments/100/500'))).toEqual(['0.png']);
  });

  it('refuses bot messages and messages with no text and no files', async () => {
    const cap = capturer();
    expect(await cap(msg({ authorIsBot: true }), 'u')).toEqual({ status: 'not-quotable' });
    expect(await cap(msg({ content: '' }), 'u')).toEqual({ status: 'not-quotable' });
    expect(store.findByMessageId('500')).toBeNull();
  });

  it('treats whitespace-only text with no files as not quotable', async () => {
    expect(await capturer()(msg({ content: ' \n\t ' }), 'u')).toEqual({ status: 'not-quotable' });
  });

  it('reports a duplicate for an already quoted message', async () => {
    const cap = capturer();
    expect((await cap(msg(), 'u')).status).toBe('saved');
    expect(await cap(msg(), 'u2')).toEqual({ status: 'duplicate' });
    expect(store.getByNumber('100', 2)).toBeNull();
  });

  it('saves once when two captures of the same message run concurrently', async () => {
    const cap = capturer();
    const [a, b] = await Promise.all([cap(msg(), 'u1'), cap(msg(), 'u2')]);
    expect([a.status, b.status].sort()).toEqual(['duplicate', 'saved']);
    expect(store.getByNumber('100', 2)).toBeNull();
  });

  it('keeps stored files when save loses a race to another writer', async () => {
    const racing: QuoteStore = { ...store, save: () => null };
    const result = await capturer(fakeFetch(), racing)(msg({ files: [png()] }), 'u');
    expect(result).toEqual({ status: 'duplicate' });
    expect(await readdir(join(dataDir, 'attachments/100/500'))).toEqual(['0.png']);
  });

  it('still saves when an image fails, and reports the count', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const bad = 'https://cdn.test/bad.png';
    const files = [png(), png(bad)];
    const result = await capturer(fakeFetch([bad]))(msg({ files }), 'u');
    expect(result.status).toBe('saved');
    if (result.status !== 'saved') return;
    expect(result.failedImages).toBe(1);
    expect(result.quote.attachments.map((a) => a.storedPath)).toEqual([
      'attachments/100/500/0.png',
      null,
    ]);
    expect(errors).toHaveBeenCalledOnce();
    errors.mockRestore();
  });

  it('can capture the same message again after a failed attempt', async () => {
    let calls = 0;
    const flaky: QuoteStore = {
      ...store,
      save(q) {
        if (calls++ === 0) throw new Error('disk full');
        return store.save(q);
      },
    };
    const cap = capturer(fakeFetch(), flaky);
    const m = msg({ files: [png()] });
    await expect(cap(m, 'u')).rejects.toThrow('disk full');
    await expect(readdir(join(dataDir, 'attachments/100/500'))).rejects.toThrow();
    const again = await cap(m, 'u');
    expect(again.status).toBe('saved');
    expect(await readdir(join(dataDir, 'attachments/100/500'))).toEqual(['0.png']);
  });
});

describe('savedReplyOptions', () => {
  const saved = (number: number, failedImages: number) =>
    ({
      status: 'saved',
      failedImages,
      quote: { number },
    }) as unknown as Extract<CaptureResult, { status: 'saved' }>;

  it('builds the saved reply', () => {
    expect(savedReplyOptions(saved(124, 0))).toEqual({
      content: 'Saved as quote #124.',
      allowedMentions: { parse: [], repliedUser: false },
      failIfNotExists: false,
    });
    expect(savedReplyOptions(saved(124, 1)).content).toBe(
      'Saved as quote #124. 1 image could not be saved.',
    );
    expect(savedReplyOptions(saved(124, 2)).content).toBe(
      'Saved as quote #124. 2 images could not be saved.',
    );
  });
});
