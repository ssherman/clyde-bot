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
      const guild = interaction.guild;
      if (!interaction.inGuild() || !guild) {
        await interaction.reply({
          content: 'This command only works in a server.',
          flags: MessageFlags.Ephemeral,
          allowedMentions: NO_MENTIONS,
        });
        return;
      }
      // An uncached thread leaves interaction.channel null; fetch it so it still counts as its parent.
      const channel =
        interaction.channel ??
        (await interaction.client.channels.fetch(interaction.channelId).catch(() => null));
      const scopeChannelId = channel ? resolveScopeChannelId(channel) : interaction.channelId;
      const selection = selectQuote(getStore(ctx), ctx.config.quoteScope, {
        guildId: guild.id,
        scopeChannelId,
        userId: interaction.options.getUser('user')?.id,
        number: interaction.options.getInteger('id') ?? undefined,
      });
      if (selection.kind === 'none') {
        await interaction.reply({
          content: selection.message,
          flags: MessageFlags.Ephemeral,
          allowedMentions: NO_MENTIONS,
        });
        return;
      }
      // Acknowledge now: the member lookup and image upload below can outlast Discord's 3 seconds.
      await interaction.deferReply();
      const { quote } = selection;
      const authorInGuild = await guild.members
        .fetch(quote.authorId)
        .then(() => true)
        .catch(() => false);
      const view = formatQuote(quote, { authorInGuild });
      await interaction.editReply(buildQuoteReply(view, quote, ctx.config.dataDir));
    },
  };
}
