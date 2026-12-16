import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDatabase } from '../../db/database.js';
import { NEEDS_PERMISSION, hiddenPreview, removalMessage, removeQuote } from './remove.js';
import { createQuoteStore, type NewQuote, type QuoteStore } from './store.js';

function quote(overrides: Partial<NewQuote> = {}): NewQuote {
  return {
    guildId: '100',
    channelId: '200',
    scopeChannelId: '200',
    messageId: '300',
    authorId: '400',
    authorName: 'Alice',
    content: 'hello',
    messageTimestamp: 1_700_000_000_000,
    savedById: '500',
    savedAt: 1_700_000_100_000,
    attachments: [],
    ...overrides,
  };
}

describe('removeQuote', () => {
  let dataDir: string;
  let store: QuoteStore;

  beforeEach(async () => {
    dataDir = await mkdtemp(path.join(os.tmpdir(), 'quote-remove-'));
    store = createQuoteStore(openDatabase(':memory:'));
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(dataDir, { recursive: true, force: true });
  });

  async function saveWithImage(): Promise<string> {
    const dir = path.join(dataDir, 'attachments/100/300');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, '0.png'), 'x');
    store.save(
      quote({
        attachments: [
          {
            kind: 'image',
            filename: 'a.png',
            contentType: 'image/png',
            size: 1,
            storedPath: 'attachments/100/300/0.png',
          },
        ],
      }),
    );
    return dir;
  }

  it('removes the quote and its stored files', async () => {
    const dir = await saveWithImage();
    const removed = await removeQuote({ store, dataDir }, '100', 1);
    expect(removed?.number).toBe(1);
    expect(removed?.attachments).toHaveLength(1);
    expect(store.getByNumber('100', 1)).toBeNull();
    expect(existsSync(dir)).toBe(false);
  });

  it('returns null for an unknown number and touches nothing', async () => {
    const dir = await saveWithImage();
    expect(await removeQuote({ store, dataDir }, '100', 999)).toBeNull();
    expect(store.getByNumber('100', 1)).not.toBeNull();
    expect(existsSync(dir)).toBe(true);
  });

  it('removes a quote that has no stored files', async () => {
    store.save(quote());
    const removed = await removeQuote({ store, dataDir }, '100', 1);
    expect(removed?.content).toBe('hello');
    expect(store.getByNumber('100', 1)).toBeNull();
  });

  it('does not remove a quote from another guild', async () => {
    const dir = await saveWithImage();
    expect(await removeQuote({ store, dataDir }, '101', 1)).toBeNull();
    expect(store.getByNumber('100', 1)).not.toBeNull();
    expect(existsSync(dir)).toBe(true);
  });

  it('logs and still returns the quote when deleting files fails', async () => {
    store.save(quote());
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const deleteFiles = vi.fn().mockRejectedValue(new Error('disk on fire'));
    const removed = await removeQuote({ store, dataDir, deleteFiles }, '100', 1);
    expect(removed?.number).toBe(1);
    expect(store.getByNumber('100', 1)).toBeNull();
    expect(deleteFiles).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledOnce();
  });
});

describe('removalMessage', () => {
  it('gives the exact text for each outcome', () => {
    expect(NEEDS_PERMISSION).toBe('You need the Manage Messages permission to remove quotes.');
    expect(removalMessage('no-permission', 124)).toBe(NEEDS_PERMISSION);
    expect(removalMessage('not-found', 999)).toBe("Quote #999 doesn't exist.");
    expect(removalMessage('removed', 124)).toBe('Removed quote #124.');
    expect(removalMessage('already-removed', 124)).toBe('Quote #124 was already removed.');
    expect(removalMessage('not-removed', 124)).toBe('Quote #124 was not removed.');
    expect(removalMessage('failed', 124)).toBe('Something went wrong. Quote #124 was not removed.');
  });
});

describe('hiddenPreview', () => {
  it('says why the content is missing', () => {
    expect(hiddenPreview(124)).toBe(
      "Quote #124 is from a channel you can't see, or one that no longer exists, so its content isn't shown.",
    );
  });
});
