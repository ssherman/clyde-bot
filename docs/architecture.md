# Architecture

## Startup order

`src/index.ts` runs these steps in order:

1. `loadConfig(process.env)` reads and validates the settings. A `ConfigError` (for example a missing `DISCORD_TOKEN`) is printed and the process exits with status 1.
2. `openDatabase(<DATA_DIR>/clyde.db)` creates the data folder if needed, opens SQLite and applies pending migrations.
3. An `AppContext` of `{ config, db, fetch }` is built, and the discord.js client is created.
4. Each feature's optional `register(client, ctx)` is called, which attaches event listeners such as the reaction handler.
5. The interaction router is attached to `InteractionCreate`.
6. On `ClientReady`, all commands are registered with Discord in one call (`client.application.commands.set`), which replaces the previous set globally. Duplicate command names across features throw.
7. `client.login` connects. On `SIGINT` or `SIGTERM` the client is destroyed, the database closed, and the process exits with status 0.

## Feature and Command contracts

Defined in `src/core/feature.ts`.

- `AppContext`: `config` (parsed settings), `db` (the SQLite handle) and `fetch` (the HTTP function, type `FetchFn` from `src/core/http.ts`).
- `Command`: `data` (the slash command as JSON, usually from `SlashCommandBuilder.toJSON()`), `execute(interaction, ctx)`, and an optional `autocomplete(interaction, ctx)`.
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

## Error handling in the router

`src/core/router.ts` builds one handler for all interactions from the feature list. It looks commands up by name.

- If a command's `execute` throws, the error is logged and the user gets the ephemeral message `Something went wrong. Please try again.` It is sent as a follow-up if the command had already replied or deferred, otherwise as the reply.
- If an autocomplete handler throws, the error is logged and an empty list of choices is returned.
- If sending the error response itself fails, that is logged and swallowed, so a failure never crashes the process.

Expected failures (an unknown place, a missing quote, a missing permission) are handled inside the feature and have their own messages; the router only catches what the feature did not expect.
