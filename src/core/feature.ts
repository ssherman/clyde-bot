import type {
  AutocompleteInteraction,
  ChatInputCommandInteraction,
  Client,
  RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord.js';
import type { Config } from '../config.js';
import type { Db } from '../db/database.js';
import type { FetchFn } from './http.js';

export interface AppContext {
  config: Config;
  db: Db;
  fetch: FetchFn;
}

export interface Command {
  data: RESTPostAPIChatInputApplicationCommandsJSONBody;
  execute(interaction: ChatInputCommandInteraction, ctx: AppContext): Promise<void>;
  autocomplete?(interaction: AutocompleteInteraction, ctx: AppContext): Promise<void>;
}

export interface Feature {
  name: string;
  commands: Command[];
  register?(client: Client, ctx: AppContext): void;
}
