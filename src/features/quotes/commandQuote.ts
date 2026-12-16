import { existsSync } from 'node:fs';
import path from 'node:path';
import {
  AttachmentBuilder,
  EmbedBuilder,
  InteractionContextType,
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from 'discord.js';
import type { AppContext, Command } from '../../core/feature.js';
import { resolveScopeChannelId } from './capture.js';
import { checkVisibility } from './commandAccess.js';
import { NO_MENTIONS, formatQuote, jumpLink, type QuoteView } from './format.js';
import { selectQuote } from './select.js';
import type { Quote, QuoteStore } from './store.js';

/** Existing stored image files for a view, as { file path, attachment name }. Unsafe or missing paths are skipped. */
function existingImages(view: QuoteView, dataDir: string): { file: string; name: string }[] {
  const root = path.resolve(dataDir);
  const found: { file: string; name: string }[] = [];
  for (const stored of view.imagePaths) {
    const file = path.resolve(root, stored);
    const relative = path.relative(root, file);
    if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) continue;
    if (!existsSync(file)) continue;
    found.push({ file, name: path.basename(file) });
  }
  return found;
}

/**
 * Reply payload for a quote: one embed per image sharing the jump-link url (Discord shows them as
 * a gallery), the first carrying title and description. Images missing from disk are skipped.
 */
export function buildQuoteReply(view: QuoteView, quote: Quote, dataDir: string) {
  const url = jumpLink(quote);
  const images = existingImages(view, dataDir);
  const first = new EmbedBuilder().setTitle(view.title).setDescription(view.body).setURL(url);
  const embeds = [first];
  images.forEach((image, index) => {
    const embed = index === 0 ? first : new EmbedBuilder().setURL(url);
    embed.setImage(`attachment://${image.name}`);
    if (index > 0) embeds.push(embed);
  });
  return {
    embeds,
    files: images.map((image) => new AttachmentBuilder(image.file, { name: image.name })),
    allowedMentions: NO_MENTIONS,
  };
}

export function createQuoteCommand(getStore: (ctx: AppContext) => QuoteStore): Command {
  return {
    data: new SlashCommandBuilder()
      .setName('quote')
      .setDescription('Show a saved quote')
      .setContexts(InteractionContextType.Guild)
      .addUserOption((option) =>
        option.setName('user').setDescription('Only quotes from this member'),
      )
      .addIntegerOption((option) =>
        option.setName('id').setDescription('A specific quote number').setMinValue(1),
      )
      .toJSON(),

    async execute(interaction: ChatInputCommandInteraction, ctx: AppContext) {
      if (!interaction.inCachedGuild()) {
        await interaction.reply({
          content: 'This command only works in a server.',
          flags: MessageFlags.Ephemeral,
          allowedMentions: NO_MENTIONS,
        });
        return;
      }
      const { guild, member } = interaction;
      // An uncached thread leaves interaction.channel null; fetch it so it still counts as its parent.
      const channel =
        interaction.channel ??
        (await guild.channels.fetch(interaction.channelId).catch(() => null));
      const number = interaction.options.getInteger('id') ?? undefined;
      const random = number === undefined;
      // A random pick is always public, and may have to look up several threads before it finds a
      // quote it can show, so acknowledge it first. A numbered quote needs at most two lookups, and
      // they decide whether the reply is public.
      if (random) await interaction.deferReply();
      const scopeChannelId = channel ? resolveScopeChannelId(channel) : interaction.channelId;
      const selection = await selectQuote(
        getStore(ctx),
        ctx.config.quoteScope,
        {
          guildId: guild.id,
          scopeChannelId,
          userId: interaction.options.getUser('user')?.id,
          number,
        },
        (quote) => checkVisibility({ guild, member, here: channel }, quote, { publicOnly: random }),
      );
      if (selection.kind === 'none') {
        const message = {
          content: selection.message,
          flags: MessageFlags.Ephemeral,
          allowedMentions: NO_MENTIONS,
        } as const;
        if (random) {
          // The public placeholder can't be made private, so replace it with a private follow-up.
          await interaction.deleteReply();
          await interaction.followUp(message);
        } else {
          await interaction.reply(message);
        }
        return;
      }
      const { quote, audience } = selection;
      if (!random) {
        // Acknowledge now: the member lookup and image upload can outlast Discord's 3 seconds.
        await interaction.deferReply(
          audience === 'caller' ? { flags: MessageFlags.Ephemeral } : undefined,
        );
      }
      const authorInGuild = await guild.members
        .fetch(quote.authorId)
        .then(() => true)
        .catch(() => false);
      const view = formatQuote(quote, { authorInGuild });
      await interaction.editReply(buildQuoteReply(view, quote, ctx.config.dataDir));
    },
  };
}
