import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from 'discord.js';
import type { AppContext, Command } from '../../core/feature.js';
import { buildQuoteReply } from './commandQuote.js';
import { NO_MENTIONS, formatQuote } from './format.js';
import { removalMessage, removeQuote, type RemovalOutcome } from './remove.js';
import type { QuoteStore } from './store.js';

const CONFIRM_ID = 'quote-remove:confirm';
const CANCEL_ID = 'quote-remove:cancel';
const CONFIRM_TIMEOUT_MS = 60_000;

export function createRemoveCommand(getStore: (ctx: AppContext) => QuoteStore): Command {
  async function say(
    interaction: ChatInputCommandInteraction,
    outcome: RemovalOutcome,
    number: number,
  ): Promise<void> {
    await interaction.reply({
      content: removalMessage(outcome, number),
      flags: MessageFlags.Ephemeral,
      allowedMentions: NO_MENTIONS,
    });
  }

  return {
    data: new SlashCommandBuilder()
      .setName('quote-remove')
      .setDescription('Remove a saved quote')
      .setContexts(InteractionContextType.Guild)
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addIntegerOption((option) =>
        option
          .setName('id')
          .setDescription('The quote number to remove')
          .setMinValue(1)
          .setRequired(true),
      )
      .toJSON(),

    async execute(interaction: ChatInputCommandInteraction, ctx: AppContext) {
      const guild = interaction.guild;
      const number = interaction.options.getInteger('id', true);
      if (!interaction.inGuild() || !guild) {
        await interaction.reply({
          content: 'This command only works in a server.',
          flags: MessageFlags.Ephemeral,
          allowedMentions: NO_MENTIONS,
        });
        return;
      }
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
        await say(interaction, 'no-permission', number);
        return;
      }
      const store = getStore(ctx);
      const quote = store.getByNumber(guild.id, number);
      if (!quote) {
        await say(interaction, 'not-found', number);
        return;
      }

      // Acknowledge now: the member lookup and image upload below can outlast Discord's 3 seconds.
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const authorInGuild = await guild.members
        .fetch(quote.authorId)
        .then(() => true)
        .catch(() => false);
      const preview = buildQuoteReply(
        formatQuote(quote, { authorInGuild }),
        quote,
        ctx.config.dataDir,
      );
      const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(CONFIRM_ID)
          .setLabel('Remove quote')
          .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
          .setCustomId(CANCEL_ID)
          .setLabel('Cancel')
          .setStyle(ButtonStyle.Secondary),
      );
      // The deferral already made the reply ephemeral; editReply keeps it that way.
      const message = await interaction.editReply({ ...preview, components: [buttons] });

      let choice;
      try {
        choice = await message.awaitMessageComponent({
          componentType: ComponentType.Button,
          filter: (click) => click.user.id === interaction.user.id,
          time: CONFIRM_TIMEOUT_MS,
        });
      } catch {
        // Timed out without an answer: leave the quote alone.
        await interaction.editReply({
          content: removalMessage('not-removed', number),
          embeds: [],
          attachments: [],
          components: [],
          allowedMentions: NO_MENTIONS,
        });
        return;
      }

      let outcome: RemovalOutcome = 'not-removed';
      if (choice.customId === CONFIRM_ID) {
        try {
          const removed = await removeQuote(
            { store, dataDir: ctx.config.dataDir },
            guild.id,
            number,
          );
          outcome = removed ? 'removed' : 'already-removed';
        } catch (error) {
          // The click must still be answered, so report the failure on the message.
          console.error(`Failed to remove quote #${number} in guild ${guild.id}:`, error);
          outcome = 'failed';
        }
      }
      await choice.update({
        content: removalMessage(outcome, number),
        embeds: [],
        attachments: [],
        components: [],
        allowedMentions: NO_MENTIONS,
      });
    },
  };
}
