# Architecture

## Startup order

`src/index.ts` runs these steps in order:

1. `loadConfig(process.env)` reads and validates the settings. A `ConfigError` (for example a missing `DISCORD_TOKEN`) is printed and the process exits with status 1.
2. `collectCommandData(features)` gathers every command definition. If two commands share a name, the error message (naming the command and feature) is printed and the process exits with status 1, before the database is opened or Discord is contacted.
3. `openDatabase(<DATA_DIR>/clyde.db)` creates the data folder if needed, opens SQLite and applies pending migrations.
4. An `AppContext` of `{ config, db, fetch, rateLimiter }` is built, and the discord.js client is created.
5. Each feature's optional `register(client, ctx)` is called, which attaches event listeners such as the reaction handler.
6. The interaction router is attached to `InteractionCreate`.
7. On `ClientReady`, all commands are registered with Discord in one call (`client.application.commands.set`), which replaces the previous set globally. `registerCommands` checks for duplicate names again; a failure there is logged as `Failed to register commands:` and the bot keeps running.
8. `client.login` connects. If it fails (for example Discord refuses the connection because the Message Content intent is not enabled, close code 4014), the error is printed and the process exits with status 1. On `SIGINT` or `SIGTERM` the client is destroyed, the database closed, and the process exits with status 0.

## Feature and Command contracts

Defined in `src/core/feature.ts`.

- `AppContext`: `config` (parsed settings), `db` (the SQLite handle) and `fetch` (the HTTP function, type `FetchFn` from `src/core/http.ts`) and `rateLimiter` (the shared per-user limit from `src/core/rateLimit.ts`).
- `Command`: `data` (the slash command as JSON, usually from `SlashCommandBuilder.toJSON()`), `execute(interaction, ctx)`, an optional `autocomplete(interaction, ctx)`, and an optional `rateLimitExempt` flag.
- `Feature`: `name`, `commands`, and an optional `register(client, ctx)` for anything that is not a slash command.

The list of active features is the array in `src/features/index.ts`. There is no auto-discovery.

## Logic and adapter split

Inside a feature folder, files that decide what to do (parsing input, choosing a quote, formatting text, talking to Open-Meteo, reading and writing the store and files) do not import `discord.js`. Only `command*.ts`, `reactionHandler.ts` and `index.ts` do. The adapters translate discord.js objects into plain values, call the logic, and turn the result into a reply.

This keeps nearly all behavior testable with plain function calls, fake `fetch` functions, in-memory databases and temporary directories, with no Discord connection. The adapters stay thin enough to be checked by reading and by the live check against a real server.

## Database and migrations

SQLite through `better-sqlite3`, opened with WAL journaling and foreign keys on. Migrations are in `src/db/migrations.ts` as `{ id, sql }` entries in order. The schema version is stored in SQLite's `user_version`. On open, every migration with an id above the stored version runs in its own transaction, and the version is updated in the same transaction. To change the schema, append a migration with the next id; never edit an existing one. The current tables are described in [the quotes document](features/quotes.md).

## Where files are stored

Everything lives under `DATA_DIR` (default `./data`; `/data` in the container):

- `clyde.db` (plus `-wal` and `-shm` files while running): the database.
- `attachments/<guild id>/<message id>/<position>.<ext>`: stored quote images.

Paths of stored images are kept in the database relative to `DATA_DIR`, and are checked to stay inside it before being read.

## Rate limiting

`src/core/rateLimit.ts` allows each user `RATE_LIMIT_ACTIONS` actions in any `RATE_LIMIT_SECONDS` (defaults 5 and 30; 0 actions turns it off). There is one limiter per process, held in memory. The router counts every slash command before running it, unless the command sets `rateLimitExempt`, and refuses with an ephemeral message. Anything else a user can trigger, such as a reaction, should call `ctx.rateLimiter.take(userId)` itself before doing any work; a result above 0 means refuse. Autocomplete is not counted, since it fires on every keystroke.

## Error handling in the router

`src/core/router.ts` builds one handler for all interactions from the feature list. It looks commands up by name.

- If a command's `execute` throws, the error is logged and the user gets the message `Something went wrong. Please try again.` How it is sent depends on how far the command got:
  - not yet acknowledged: as an ephemeral reply;
  - deferred but not yet answered: with `editReply`, replacing the "thinking" placeholder. It keeps the visibility chosen when deferring, so after a public deferral (as `/weather` and `/quote` do) the error is public;
  - already answered: as an ephemeral follow-up.
- If an autocomplete handler throws, the error is logged and an empty list of choices is returned.
- If sending the error response itself fails, that is logged and swallowed, so a failure never crashes the process.

Expected failures (an unknown place, a missing quote, a missing permission) are handled inside the feature and have their own messages; the router only catches what the feature did not expect.
