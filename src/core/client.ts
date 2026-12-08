import { Client, GatewayIntentBits, Partials } from 'discord.js';
import type { RESTPostAPIChatInputApplicationCommandsJSONBody } from 'discord.js';
import type { Feature } from './feature.js';

export function createClient(): Client {
  return new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessageReactions,
      GatewayIntentBits.MessageContent,
    ],
    partials: [Partials.Message, Partials.Channel, Partials.Reaction],
  });
}

export function collectCommandData(
  features: Feature[],
): RESTPostAPIChatInputApplicationCommandsJSONBody[] {
  const seen = new Set<string>();
  const data: RESTPostAPIChatInputApplicationCommandsJSONBody[] = [];
  for (const feature of features) {
    for (const command of feature.commands) {
      if (seen.has(command.data.name)) {
        throw new Error(
          `Duplicate command name "${command.data.name}" (feature "${feature.name}")`,
        );
      }
      seen.add(command.data.name);
      data.push(command.data);
    }
  }
  return data;
}

export async function registerCommands(client: Client<true>, features: Feature[]): Promise<void> {
  await client.application.commands.set(collectCommandData(features));
}
