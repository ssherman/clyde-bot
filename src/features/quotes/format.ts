import type { Quote } from './store.js';

export interface QuoteView {
  title: string;
  /** Quoted text, then file lines, then the attribution lines. */
  body: string;
  /** storedPath of each stored image, in order. */
  imagePaths: string[];
}

/** Message policy for anything containing quoted text: never ping. */
export const NO_MENTIONS: { parse: [] } = { parse: [] };

/** Discord's embed description limit. */
const MAX_BODY = 4096;
const SEPARATOR = '\n\n';
/**
 * Longest file name shown in a quote. A message can carry ten attachments with 255-character
 * names, which escaped would overflow MAX_BODY on their own; at this length the file lines and
 * attribution always leave room for the quoted text.
 */
const MAX_FILE_NAME = 60;

export function jumpLink(quote: Pick<Quote, 'guildId' | 'channelId' | 'messageId'>): string {
  return `https://discord.com/channels/${quote.guildId}/${quote.channelId}/${quote.messageId}`;
}

export function escapeMarkdown(text: string): string {
  return text.replace(/[\\*_~`|>]/g, '\\$&');
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  if (max < 1) return '';
  let cut = text.slice(0, max - 1);
  const last = cut.charCodeAt(cut.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1); // do not split a surrogate pair
  return `${cut}…`;
}

export function formatQuote(quote: Quote, opts: { authorInGuild: boolean }): QuoteView {
  const imagePaths: string[] = [];
  const fileLines: string[] = [];
  for (const a of quote.attachments) {
    if (a.kind === 'image' && a.storedPath !== null) imagePaths.push(a.storedPath);
    else {
      const name = escapeMarkdown(truncate(a.filename, MAX_FILE_NAME));
      fileLines.push(a.kind === 'image' ? `🖼️ ${name} (not saved)` : `📎 ${name}`);
    }
  }

  const author = opts.authorInGuild ? `<@${quote.authorId}>` : escapeMarkdown(quote.authorName);
  const attribution =
    `— ${author} · <#${quote.channelId}> · <t:${Math.floor(quote.messageTimestamp / 1000)}:D>` +
    ` · [jump to message](${jumpLink(quote)})\nsaved by <@${quote.savedById}>`;

  const rest = [fileLines.join('\n'), attribution].filter((part) => part !== '').join(SEPARATOR);
  let text = quote.content;
  if (text !== '') text = truncate(text, MAX_BODY - rest.length - SEPARATOR.length);
  const body = text === '' ? rest : `${text}${SEPARATOR}${rest}`;

  return { title: `💬 Quote #${quote.number}`, body, imagePaths };
}
