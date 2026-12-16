import type {
  AutocompleteInteraction,
  ChatInputCommandInteraction,
  Client,
  RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord.js';
import type { Config } from '../config.js';
import type { Db } from '../db/database.js';
import type { FetchFn } from './http.js';
import type { RateLimiter } from './rateLimit.js';

export interface AppContext {
  config: Config;
  db: Db;
  fetch: FetchFn;
  /** One per-user limit shared by commands and other user-triggered actions. */
  rateLimiter: RateLimiter;
}

export interface Command {
  data: RESTPostAPIChatInputApplicationCommandsJSONBody;
  execute(interaction: ChatInputCommandInteraction, ctx: AppContext): Promise<void>;
  /** Set for commands that must not count towards, or be refused by, the per-user rate limit. */
  rateLimitExempt?: boolean;
  autocomplete?(interaction: AutocompleteInteraction, ctx: AppContext): Promise<void>;
}

export interface Feature {
  name: string;
  commands: Command[];
  register?(client: Client, ctx: AppContext): void;
}
