import { MessageFlags } from 'discord.js';
import type { Interaction } from 'discord.js';
import type { AppContext, Command, Feature } from './feature.js';
import { rateLimitMessage } from './rateLimit.js';

export const GENERIC_ERROR = 'Something went wrong. Please try again.';

export function createInteractionHandler(
  features: Feature[],
  ctx: AppContext,
): (interaction: Interaction) => Promise<void> {
  const commands = new Map<string, Command>();
  for (const feature of features) {
    for (const command of feature.commands) {
      commands.set(command.data.name, command);
    }
  }

  return async (interaction) => {
    try {
      if (interaction.isChatInputCommand()) {
        const command = commands.get(interaction.commandName);
        if (!command) return;
        const waitMs = command.rateLimitExempt ? 0 : ctx.rateLimiter.take(interaction.user.id);
        if (waitMs > 0) {
          await interaction.reply({
            content: rateLimitMessage(waitMs),
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        try {
          await command.execute(interaction, ctx);
        } catch (error) {
          console.error(`Command /${interaction.commandName} failed:`, error);
          const message = { content: GENERIC_ERROR, flags: MessageFlags.Ephemeral } as const;
          if (interaction.replied) {
            await interaction.followUp(message);
          } else if (interaction.deferred) {
            // Replaces the "thinking" placeholder; it keeps the visibility chosen when deferring.
            await interaction.editReply({ content: GENERIC_ERROR });
          } else {
            await interaction.reply(message);
          }
        }
      } else if (interaction.isAutocomplete()) {
        const command = commands.get(interaction.commandName);
        if (!command?.autocomplete) return;
        try {
          await command.autocomplete(interaction, ctx);
        } catch (error) {
          console.error(`Autocomplete for /${interaction.commandName} failed:`, error);
          await interaction.respond([]);
        }
      }
    } catch (error) {
      console.error('Failed to send error response:', error);
    }
  };
}
