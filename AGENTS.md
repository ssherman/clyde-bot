# AGENTS.md

clyde-bot is a Discord bot written in TypeScript with discord.js v14. It provides a `/weather` command and a quote book (`/quote`, `/quote-remove`, and saving a message by reacting with an emoji).

## Commands

- `npm run dev`: run the bot from source with auto-reload. Reads `.env` if present.
- `npm run check`: typecheck, lint, format check and tests. It must pass before every commit.
- `npm test`: run the tests once (vitest).
- `npm run build`: compile to `dist/` using `tsconfig.build.json` (tests excluded).
- `npm run format`: apply Prettier.

## Layout

```
src/index.ts                  startup: config, command-name check, database, client, features, login
src/config.ts                 loadConfig and ConfigError
src/db/database.ts            openDatabase, Db type, migration runner
src/db/migrations.ts          ordered SQL migrations
src/core/feature.ts           Feature, Command and AppContext types
src/core/router.ts            interaction routing and error replies
src/core/client.ts            client creation, command registration
src/core/http.ts              FetchFn type
src/core/rateLimit.ts         per-user rate limit shared by commands and reactions
src/features/index.ts         explicit list of features
src/features/weather/         /weather (openMeteo, resolve, format, cache, command, index)
src/features/quotes/          quote book (store, attachments, capture, select, format, remove,
                              reactionHandler, commandAccess, commandQuote, commandRemove, index)
docs/                         architecture.md, deployment.md, features/<feature>.md
scripts/deploy-lxc.sh         build and install/update the bot in an Alpine LXC container
deploy/lxc/clyde-bot.initd    OpenRC service file that script installs
```

Tests sit beside the code as `<name>.test.ts`. Design and plan documents are in `docs/superpowers/`; treat them as history, not as the current description of the code.

## Conventions

- ESM with NodeNext resolution: relative imports end in `.js`, even for `.ts` files. Node 24 or newer.
- TypeScript is strict with `noUncheckedIndexedAccess`. Do not use `any` without a comment saying why. This applies to tests too; cast to a specific shape instead.
- Slash commands only. Commands are guild-only (`setContexts(InteractionContextType.Guild)`).
- Files under `src/features/<name>/` other than `command*.ts`, `reactionHandler.ts` and `index.ts` must not import from `discord.js`. They hold plain logic that takes and returns plain data. The adapter files translate between discord.js objects and that logic.
- Network and state are injected. Code that makes HTTP calls takes a `FetchFn` (exported from `src/core/http.ts`); `AppContext.fetch` carries the real `fetch`. State lives in the SQLite `Db` from `AppContext`. Command factories that need database-backed state take a `getStore(ctx)` getter, as `createQuoteCommand` does; in-memory state such as the weather cache is passed to the factory directly.
- Tests never touch the network or Discord. Fake `fetch` by passing a function in, use `openDatabase(':memory:')` for databases, and use a directory from `fs.mkdtemp` (removed afterwards) for files.
- Every message that contains quoted or user-supplied text sets `allowedMentions: { parse: [] }`. In the quotes feature this is the `NO_MENTIONS` constant in `src/features/quotes/format.ts`.
- All quote data is keyed by guild id.
- Never show a stored quote without `checkVisibility` from `src/features/quotes/commandAccess.ts`. It keeps quotes from private channels and threads out of places where people couldn't read the original.
- Anything a user can trigger outside a slash command calls `ctx.rateLimiter.take(userId)` before doing work. The router already does this for commands.
- Temperatures read `72°F (22°C)`: Fahrenheit first, both rounded to whole numbers. Wind is in mph. Weather replies carry the footer `Weather data by Open-Meteo.com`.
- Settings come only from environment variables, parsed in `src/config.ts` and documented in `.env.example`.

## Docs rule

Every feature has exactly one file in `docs/features/`. Read it before changing the feature. Update it in the same commit as any behavior change. A new feature adds a new file and a line in `docs/README.md`.

## Adding a feature

1. Create `src/features/<name>/` with logic files, tests, and adapter files (`command*.ts`, optionally `reactionHandler.ts`).
2. In `src/features/<name>/index.ts`, export a `Feature` (`name`, `commands`, and optionally `register(client, ctx)` for event listeners).
3. Add it to the array in `src/features/index.ts`. Command names must be unique across features: on a duplicate, `src/index.ts` prints the error and exits with status 1 before connecting to Discord.
4. If it stores data, append a migration to `src/db/migrations.ts` with the next id. Never edit an existing migration.
5. Write `docs/features/<name>.md` and link it from `docs/README.md`.
6. Run `npm run check`.

## Commits

Use conventional commit messages (`feat(quotes): ...`, `fix(weather): ...`, `docs: ...`, `chore: ...`). Keep one logical change per commit, and run `npm run check` first.
