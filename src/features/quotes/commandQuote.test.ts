import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildQuoteReply } from './commandQuote.js';
import type { Quote } from './store.js';

const QUOTE = { guildId: 'g', channelId: 'c', messageId: 'm' } as Quote;
const VIEW = {
  title: 'T',
  body: 'B',
  imagePaths: ['a/0.png', 'a/1.png', '../outside.png', 'a/gone.png'],
};

describe('buildQuoteReply', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'quote-reply-'));
    await mkdir(path.join(dir, 'a'));
    await writeFile(path.join(dir, 'a/0.png'), 'x');
    await writeFile(path.join(dir, 'a/1.png'), 'x');
    await writeFile(path.join(path.dirname(dir), 'outside.png'), 'x');
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
    await rm(path.join(path.dirname(dir), 'outside.png'), { force: true });
  });

  it('builds a gallery of embeds sharing the jump link, skipping unsafe and missing files', () => {
    const reply = buildQuoteReply(VIEW, QUOTE, dir);
    expect(reply.allowedMentions).toEqual({ parse: [] });
    expect(reply.files.map((f) => f.name)).toEqual(['0.png', '1.png']);
    const embeds = reply.embeds.map((e) => e.toJSON());
    expect(embeds).toHaveLength(2);
    expect(embeds[0]).toMatchObject({
      title: 'T',
      description: 'B',
      url: 'https://discord.com/channels/g/c/m',
      image: { url: 'attachment://0.png' },
    });
    expect(embeds[1]).toMatchObject({
      url: 'https://discord.com/channels/g/c/m',
      image: { url: 'attachment://1.png' },
    });
    expect(embeds[1]?.title).toBeUndefined();
  });

  it('sends a single embed and no files when there are no images', () => {
    const reply = buildQuoteReply({ ...VIEW, imagePaths: [] }, QUOTE, dir);
    expect(reply.embeds).toHaveLength(1);
    expect(reply.files).toEqual([]);
  });
});
