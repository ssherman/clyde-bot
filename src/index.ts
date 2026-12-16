import { join } from 'node:path';
import { Events } from 'discord.js';
import { ConfigError, loadConfig } from './config.js';
import { collectCommandData, createClient, registerCommands } from './core/client.js';
import type { AppContext } from './core/feature.js';
import { createRateLimiter } from './core/rateLimit.js';
import { createInteractionHandler } from './core/router.js';
import { openDatabase } from './db/database.js';
import { features } from './features/index.js';

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig(process.env);
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }

  // Fail fast on duplicate command names, before touching the database or Discord.
  try {
    collectCommandData(features);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }

  const db = openDatabase(join(config.dataDir, 'clyde.db'));
  const rateLimiter = createRateLimiter({
    max: config.rateLimitActions,
    windowMs: config.rateLimitSeconds * 1000,
  });
  const ctx: AppContext = { config, db, fetch, rateLimiter };
  const client = createClient();

  for (const feature of features) {
    feature.register?.(client, ctx);
  }
  const handleInteraction = createInteractionHandler(features, ctx);
  client.on(Events.InteractionCreate, (interaction) => {
    void handleInteraction(interaction);
  });
  client.once(Events.ClientReady, (readyClient) => {
    registerCommands(readyClient, features)
      .then(() => {
        console.log(
          `Logged in as ${readyClient.user.tag} in ${readyClient.guilds.cache.size} guild(s)`,
        );
      })
      .catch((error: unknown) => {
        console.error('Failed to register commands:', error);
      });
  });

  const shutdown = (): void => {
    void client.destroy().finally(() => {
      db.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await client.login(config.discordToken);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
