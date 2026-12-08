import type { FetchFn } from '../../core/http.js';
import {
  attachmentDir,
  deleteStoredAttachments,
  storeAttachments,
  type SourceFile,
} from './attachments.js';
import type { Quote, QuoteStore } from './store.js';

const VARIATION_SELECTOR = /\uFE0F/g;
const CUSTOM_FORM = /^<a?:([^:>]+):\d+>$/;

function stripVariation(text: string): string {
  return text.replace(VARIATION_SELECTOR, '');
}

/** Name of a custom emote as configured: `name`, `:name:`, `<:name:id>` or `<a:name:id>`. */
function customName(configured: string): string {
  const written = configured.trim();
  const match = CUSTOM_FORM.exec(written);
  if (match?.[1]) return match[1];
  return written.replace(/^:/, '').replace(/:$/, '');
}

export function matchesQuoteEmoji(
  configured: string,
  emoji: { id: string | null; name: string | null },
): boolean {
  if (emoji.name === null) return false;
  if (emoji.id === null) return stripVariation(emoji.name) === stripVariation(configured.trim());
  return customName(stripVariation(configured)).toLowerCase() === emoji.name.toLowerCase();
}

/** The channel quotes are scoped to: a thread counts as its parent channel. */
export function resolveScopeChannelId(channel: {
  id: string;
  parentId?: string | null;
  isThread(): boolean;
}): string {
  return channel.isThread() ? (channel.parentId ?? channel.id) : channel.id;
}

export interface QuotableMessage {
  id: string;
  guildId: string;
  channelId: string;
  scopeChannelId: string;
  authorId: string;
  authorName: string;
  authorIsBot: boolean;
  content: string;
  createdTimestamp: number;
  files: SourceFile[];
}

export type CaptureResult =
  | { status: 'saved'; quote: Quote; failedImages: number }
  | { status: 'duplicate' }
  | { status: 'not-quotable' };

export function createQuoteCapturer(deps: {
  store: QuoteStore;
  fetch: FetchFn;
  dataDir: string;
  now?: () => number;
}): (message: QuotableMessage, savedById: string) => Promise<CaptureResult> {
  const now = deps.now ?? Date.now;
  const inProgress = new Set<string>();

  return async (message, savedById) => {
    if (message.authorIsBot) return { status: 'not-quotable' };
    if (message.content.trim() === '' && message.files.length === 0) {
      return { status: 'not-quotable' };
    }
    if (inProgress.has(message.id) || deps.store.findByMessageId(message.id)) {
      return { status: 'duplicate' };
    }

    inProgress.add(message.id);
    try {
      const { attachments, failedImages } = await storeAttachments(
        { fetch: deps.fetch, dataDir: deps.dataDir },
        message.files,
        attachmentDir(message.guildId, message.id),
      );
      let quote: Quote | null;
      try {
        quote = deps.store.save({
          guildId: message.guildId,
          channelId: message.channelId,
          scopeChannelId: message.scopeChannelId,
          messageId: message.id,
          authorId: message.authorId,
          authorName: message.authorName,
          content: message.content,
          messageTimestamp: message.createdTimestamp,
          savedById,
          savedAt: now(),
          attachments,
        });
      } catch (error) {
        await deleteStoredAttachments(deps.dataDir, {
          guildId: message.guildId,
          messageId: message.id,
        });
        throw error;
      }
      // null: another writer saved this message first; the files belong to its quote.
      if (quote === null) return { status: 'duplicate' };
      return { status: 'saved', quote, failedImages };
    } finally {
      inProgress.delete(message.id);
    }
  };
}

/**
 * Options for the "Saved" reply. `failIfNotExists: false` sends it as a plain message if the
 * quoted message was deleted while it was being saved.
 */
export function savedReplyOptions(result: Extract<CaptureResult, { status: 'saved' }>): {
  content: string;
  allowedMentions: { parse: []; repliedUser: false };
  failIfNotExists: false;
} {
  let content = `Saved as quote #${result.quote.number}.`;
  if (result.failedImages > 0) {
    const noun = result.failedImages === 1 ? 'image' : 'images';
    content += ` ${result.failedImages} ${noun} could not be saved.`;
  }
  return { content, allowedMentions: { parse: [], repliedUser: false }, failIfNotExists: false };
}
