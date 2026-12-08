import { describe, expect, it } from 'vitest';
import { NO_MENTIONS, escapeMarkdown, formatQuote, jumpLink } from './format.js';
import type { Quote } from './store.js';

const QUOTE: Quote = {
  id: 1,
  number: 124,
  guildId: 'g',
  channelId: 'c',
  scopeChannelId: 'c',
  messageId: 'm',
  authorId: 'a1',
  authorName: 'Dave',
  content: "I'm not saying it was aliens, but it was aliens.",
  messageTimestamp: 1741003200000,
  savedById: 's1',
  savedAt: 1741003300000,
  attachments: [],
};

const ATTRIBUTION =
  '— <@a1> · <#c> · <t:1741003200:D> · [jump to message](https://discord.com/channels/g/c/m)\nsaved by <@s1>';

describe('formatQuote', () => {
  it('formats a text quote', () => {
    const v = formatQuote(QUOTE, { authorInGuild: true });
    expect(v.title).toBe('💬 Quote #124');
    expect(v.body).toBe(
      "I'm not saying it was aliens, but it was aliens.\n\n— <@a1> · <#c> · <t:1741003200:D> · [jump to message](https://discord.com/channels/g/c/m)\nsaved by <@s1>",
    );
    expect(v.imagePaths).toEqual([]);
  });

  it('uses the stored name, escaped, when the author has left', () => {
    expect(
      formatQuote({ ...QUOTE, authorName: '_Dave_' }, { authorInGuild: false }).body,
    ).toContain('— \\_Dave\\_ ·');
  });

  it('escapes every markdown character in the stored name', () => {
    expect(escapeMarkdown('\\*_~`|>')).toBe('\\\\\\*\\_\\~\\`\\|\\>');
  });

  it('omits the text part for an image-only quote and lists image paths in order', () => {
    const v = formatQuote(
      {
        ...QUOTE,
        content: '',
        attachments: [
          {
            position: 0,
            kind: 'image',
            filename: 'a.png',
            contentType: 'image/png',
            size: 1,
            storedPath: 'attachments/g/m/0.png',
          },
          {
            position: 1,
            kind: 'image',
            filename: 'b.jpg',
            contentType: 'image/jpeg',
            size: 1,
            storedPath: 'attachments/g/m/1.jpg',
          },
        ],
      },
      { authorInGuild: true },
    );
    expect(v.body).toBe(ATTRIBUTION);
    expect(v.imagePaths).toEqual(['attachments/g/m/0.png', 'attachments/g/m/1.jpg']);
  });

  it('lists files and unsaved images', () => {
    const v = formatQuote(
      {
        ...QUOTE,
        attachments: [
          {
            position: 0,
            kind: 'image',
            filename: 'a.png',
            contentType: 'image/png',
            size: 1,
            storedPath: 'attachments/g/m/0.png',
          },
          {
            position: 1,
            kind: 'file',
            filename: 'clip.mp4',
            contentType: 'video/mp4',
            size: 1,
            storedPath: null,
          },
          {
            position: 2,
            kind: 'image',
            filename: 'big.png',
            contentType: 'image/png',
            size: 1,
            storedPath: null,
          },
        ],
      },
      { authorInGuild: true },
    );
    expect(v.body).toContain('📎 clip.mp4\n🖼️ big.png (not saved)');
    expect(v.body).toBe(
      `${QUOTE.content}\n\n📎 clip.mp4\n🖼️ big.png (not saved)\n\n${ATTRIBUTION}`,
    );
    expect(v.imagePaths).toEqual(['attachments/g/m/0.png']);
  });

  it('escapes markdown in displayed file names', () => {
    const v = formatQuote(
      {
        ...QUOTE,
        attachments: [
          {
            position: 0,
            kind: 'file',
            filename: '**bold**_x_.txt',
            contentType: 'text/plain',
            size: 1,
            storedPath: null,
          },
          {
            position: 1,
            kind: 'image',
            filename: '||spoiler|| `sticker`.png',
            contentType: 'image/png',
            size: 1,
            storedPath: null,
          },
        ],
      },
      { authorInGuild: true },
    );
    expect(v.body).toContain('📎 \\*\\*bold\\*\\*\\_x\\_.txt\n');
    expect(v.body).toContain('🖼️ \\|\\|spoiler\\|\\| \\`sticker\\`.png (not saved)');
  });

  it('leaves mentions in the text untouched and exports a no-ping policy', () => {
    expect(
      formatQuote({ ...QUOTE, content: '@everyone <@99> hi' }, { authorInGuild: true }).body,
    ).toContain('@everyone <@99> hi');
    expect(NO_MENTIONS).toEqual({ parse: [] });
  });

  it('truncates the quoted text, not the attribution, to fit 4096 characters', () => {
    const v = formatQuote({ ...QUOTE, content: 'x'.repeat(5000) }, { authorInGuild: true });
    expect(v.body.length).toBeLessThanOrEqual(4096);
    expect(v.body.endsWith(ATTRIBUTION)).toBe(true);
    expect(v.body).toContain('…\n\n— <@a1>');
    expect(v.body.startsWith('xxx')).toBe(true);
  });

  it('keeps the body within 4096 characters when many attachments have long names', () => {
    const attachments = Array.from({ length: 10 }, (_, position) => ({
      position,
      kind: 'file' as const,
      filename: `${'_'.repeat(250)}.txt`,
      contentType: 'text/plain',
      size: 1,
      storedPath: null,
    }));
    const v = formatQuote(
      { ...QUOTE, content: 'x'.repeat(5000), attachments },
      { authorInGuild: true },
    );
    expect(v.body.length).toBeLessThanOrEqual(4096);
    expect(v.body.split('\n').filter((line) => line.startsWith('📎 '))).toHaveLength(10);
    expect(v.body).toContain('saved by <@s1>');
    expect(v.body.startsWith('x')).toBe(true);
  });

  it('shortens a long displayed file name and marks the cut', () => {
    const v = formatQuote(
      {
        ...QUOTE,
        attachments: [
          {
            position: 0,
            kind: 'file',
            filename: `${'a'.repeat(200)}.txt`,
            contentType: 'text/plain',
            size: 1,
            storedPath: null,
          },
        ],
      },
      { authorInGuild: true },
    );
    expect(v.body).toContain(`📎 ${'a'.repeat(59)}…\n`);
  });

  it('builds the jump link', () => {
    expect(jumpLink(QUOTE)).toBe('https://discord.com/channels/g/c/m');
  });
});
