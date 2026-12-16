import {
  Events,
  StickerFormatType,
  type Client,
  type Message,
  type MessageReaction,
  type PartialMessageReaction,
  type PartialUser,
  type User,
} from 'discord.js';
import type { AppContext } from '../../core/feature.js';
import type { SourceFile } from './attachments.js';
import {
  createQuoteCapturer,
  matchesQuoteEmoji,
  resolveScopeChannelId,
  savedReplyOptions,
  type QuotableMessage,
} from './capture.js';
import type { QuoteStore } from './store.js';

function collectFiles(message: Message): SourceFile[] {
  const files: SourceFile[] = [...message.attachments.values()].map((a) => ({
    url: a.url,
    filename: a.name,
    contentType: a.contentType,
    size: a.size,
  }));
  for (const sticker of message.stickers.values()) {
    if (sticker.format === StickerFormatType.Lottie) continue;
    const gif = sticker.format === StickerFormatType.GIF;
    files.push({
      url: sticker.url,
      filename: `${sticker.name}.${gif ? 'gif' : 'png'}`,
      contentType: gif ? 'image/gif' : 'image/png',
      size: 0,
    });
  }
  return files;
}

export function registerReactionHandler(client: Client, ctx: AppContext, store: QuoteStore): void {
  const capture = createQuoteCapturer({
    store,
    fetch: ctx.fetch,
    dataDir: ctx.config.dataDir,
  });

  async function onReaction(
    reaction: MessageReaction | PartialMessageReaction,
    user: User | PartialUser,
  ): Promise<void> {
    try {
      if (user.bot || user.id === client.user?.id) return;
      // The emoji is known even on a partial reaction, so unrelated reactions cost no request.
      if (!matchesQuoteEmoji(ctx.config.quoteEmoji, reaction.emoji)) return;
      // Counted before any request, so a flood of reactions stays cheap. Refusals are silent: a
      // reaction can't be answered privately.
      if (ctx.rateLimiter.take(user.id) > 0) return;
      // Always fetch from the API: without the GuildMessages intent a cached message never sees
      // edits or deletes, and its signed attachment URLs expire.
      const message = await reaction.message.fetch(true);
      if (message.guildId === null) return;

      const member =
        message.member ?? (await message.guild?.members.fetch(message.author.id).catch(() => null));
      const quotable: QuotableMessage = {
        id: message.id,
        guildId: message.guildId,
        channelId: message.channelId,
        scopeChannelId: resolveScopeChannelId(message.channel),
        authorId: message.author.id,
        authorName: member?.displayName ?? message.author.displayName,
        authorIsBot: message.author.bot || message.webhookId !== null || message.system,
        content: message.content,
        createdTimestamp: message.createdTimestamp,
        files: collectFiles(message),
      };

      const result = await capture(quotable, user.id);
      if (result.status !== 'saved') return;
      try {
        await message.reply(savedReplyOptions(result));
      } catch (error) {
        console.error(
          `Saved quote #${result.quote.number} in guild ${quotable.guildId}, but the reply failed:`,
          error,
        );
      }
    } catch (error) {
      console.error('Failed to handle quote reaction:', error);
    }
  }

  client.on(Events.MessageReactionAdd, (reaction, user) => void onReaction(reaction, user));
}
