# clyde-bot design

Date: 2026-12-08
Status: awaiting approval

Items marked **(call)** were decided by the designer, not the owner. The owner
can overrule any of them. Everything else was decided by the owner in
conversation.

## Intent

A self-hosted, open-source Discord bot for two small Discord servers. It
replaces an older bot that used `,`-prefixed commands. It starts with two
features, weather and a quote book, and is expected to grow by one feature at
a time. Most of the code will be written by coding agents, so the repo must be
easy for an agent to pick up cold.

## Goals

- `/weather` returns current conditions and a forecast for a US zip code or a
  city/state name.
- Members save a message as a quote by reacting to it with a quote emote.
- `/quote` shows a random quote, a random quote from one member, or one
  specific quote by number.
- Admins can remove quotes.
- Runs on a Proxmox home server with SQLite, with nothing else to operate.
- Each feature has one markdown file that lets an agent understand it quickly.

## Non-goals

- `,`-prefixed text commands. The old `,quote` syntax is not supported.
- Importing quotes from the old bot.
- Scale beyond a handful of servers (no sharding, no external database).
- A web dashboard or per-server configuration commands.
- Publishing a prebuilt container image.

## Anti-goals

- Quotes that ping people. Displaying a quote must never notify anyone.
- A quote book that silently loses entries. Saved quotes stay until an admin
  removes them.
- Feature code that can only be tested against live Discord.

## Constraints

- Free services only. The weather provider must need no paid plan.
- Open-Meteo's free tier is for non-commercial use, capped near 10,000 calls a
  day, and requires attribution.
- Reading the text of a reacted-to message requires Discord's privileged
  "Message Content" intent. It is a toggle in the developer portal for bots in
  fewer than 100 servers.
- The bot runs in more than one server, so all quote data is per server.

## Approaches

1. **Plain discord.js, one module per feature (chosen).** TypeScript on Node,
   discord.js used directly, SQLite, Open-Meteo. The most widely documented
   setup, so agents write it reliably and contributors recognize it. Costs a
   little hand-written plumbing for command registration and event routing.
2. **discord.js plus the Sapphire framework.** Less plumbing, but an extra
   layer with a much smaller community. Not worth it for two features.
3. **Bun instead of Node.** SQLite and TypeScript built in, but discord.js is
   developed against Node, so breakages are more likely and harder to search.

The owner picked option 1.

Library research behind the discord.js choice (checked 2026-12-08): discord.js
has 26.9k GitHub stars, a push within the last three days, and 2.3M npm
downloads a week. discord.py has 16.2k stars and its last release was March
2026. serenity (Rust) and JDA (Java) are active but far smaller.

Weather research: Open-Meteo needs no key and its location search resolved
both `90210` and `Portland, Maine` in a live test. The US National Weather
Service API is the other no-key option but is US-only and has no location
search.

## Stack

- TypeScript in strict mode, on the current Node LTS **(call)**.
- discord.js v14 (latest 14.x at build time).
- SQLite through `better-sqlite3` **(call)**, with plain SQL migrations run at
  startup **(call)**.
- Open-Meteo forecast API and geocoding API, no key.
- Vitest for tests, ESLint and Prettier **(call)**, npm **(call)**.
- MIT license **(call)**.

## Commands and behavior

All commands are slash commands. There are no prefix commands.

### Weather

`/weather location:<text>`

- `location` has autocomplete. As the member types, the bot queries Open-Meteo
  location search and offers matches labelled like "Portland, Oregon, US".
  Picking one removes ambiguity between same-named places.
- If the member submits free text without picking a suggestion, the bot uses
  the top search result **(call)**. A zip code is searched the same way as a
  name.
- Location search is worldwide, with a US preference **(call)**: a 5-digit
  number is searched as a US zip code only, and for free text a US match is
  preferred over a non-US match of the same name. Autocomplete suggestions
  are not filtered, so a member can still pick a place in any country.
- Units are the same for every location: Fahrenheit first with Celsius in
  brackets, wind in mph **(call)**.
- If nothing matches, the reply is visible only to the caller and says the
  location was not found.
- The reply is public and shows **(call)**:
  - place name, state/region and country
  - current temperature, "feels like", conditions, humidity, wind
  - today's high and low and chance of precipitation
  - a 5-day forecast: one line per day with conditions, high/low and chance of
    precipitation
  - temperatures in both units, Fahrenheit first, for example `72°F (22°C)`;
    wind in mph
  - a footer crediting Open-Meteo, as its terms require
- Times and "today" use the location's own timezone, which the location search
  returns.
- Forecast responses are cached in memory for 10 minutes per location
  **(call)**.
- If Open-Meteo fails or times out, the caller gets a private "weather service
  unavailable, try again" message.

Sketch:

```
Weather for Portland, Maine, US
Now: 41°F (5°C), feels like 36°F (2°C) · Light rain
Humidity 82% · Wind 9 mph NE
Today: high 44°F (7°C) · low 35°F (2°C) · 70% chance of precipitation

Wed  Cloudy        46°F / 33°F   20%
Thu  Sunny         49°F / 31°F    0%
...
Weather data by Open-Meteo.com
```

### Quotes: saving

- Any member reacts to a message with the quote emote and the message is
  saved. One reaction is enough.
- The quote emote is a setting. It is either a standard emoji or the name of a
  custom emote. Matching a custom emote by name lets each server have its own
  emote with the same name **(call)**. The default is 💬 **(call)**.
- This must work on messages older than the bot's current session, so the bot
  must handle reactions on messages it has not cached.
- On save, the bot replies to the quoted message with "Saved as quote #124"
  **(call)**. The reply pings no one.
- A message can be quoted once. Further quote reactions on it do nothing
  **(call)**.
- The bot's own messages and other bots' messages cannot be quoted **(call)**.
  Quoting yourself is allowed **(call)**.
- Removing the reaction does not remove the quote **(call)**.
- What is stored: the message text, the author, the channel, the message id
  and time, who saved it and when, and copies of the message's images.
- Images: up to four per quote **(call)**, each at most 10 MB **(call)**, are
  downloaded and stored on disk in the data folder. An image over the limit is
  skipped and the quote is still saved **(call)**. A message with only an
  image and no text is a valid quote.
- If an image within the limits fails to download, the quote is still saved,
  the image is recorded as not stored, and the "Saved as quote" reply says an
  image could not be saved **(call)**. There is no background retry. The same
  wording covers an image skipped for size.
- Stickers in a still or animated image format are treated as images
  **(call)**.
- Videos and other files are not downloaded. The quote records their file
  names and relies on the jump link **(call)**.
- A message with no text, no image and no file (for example a bare embed from
  a bot) is not quotable and the reaction is ignored **(call)**.
- A quote keeps its text and images if the original message is later edited or
  deleted. The owner decided this explicitly, after considering the privacy
  trade-off, because the bot serves two small servers.

### Quotes: showing

- `/quote` shows a random quote, from this channel by default (see scope
  below).
- `/quote user:<member>` shows a random quote whose author is that member,
  within the same scope.
- `/quote id:<number>` shows that quote.
- `user` and `id` together: `id` wins **(call)**.
- No match (no quotes yet, none for that member, unknown number) gives a
  message visible only to the caller.
- The reply is public and shows the quote number, the text, the stored images,
  the author, the channel, the original date, a jump link to the original
  message, and who saved it.
- Displaying a quote never pings anyone, including members mentioned inside
  the quoted text.
- The author is shown as a mention when they are still in the server and by
  the stored name otherwise **(call)**.
- Random quotes are scoped by a setting, `QUOTE_SCOPE`. The owner asked for
  this to be configurable, with per-channel as the default, matching the old
  bot.
  - `channel` (default): `/quote` and `/quote user:` pick only from quotes
    whose original message was in the channel where the command is run.
  - `server`: they pick from every quote in the server. In this mode a quote
    saved in a restricted channel can appear in any channel.
  - The setting is one environment variable applied to every server the bot
    is in **(call)**. There is no per-server override.
  - `/quote id:` returns the quote from any channel in the server in both
    modes **(call)**.
  - A thread counts as its parent channel, both when a quote is saved in a
    thread and when `/quote` is run in one **(call)**.
  - "No match" messages name the scope, for example "No quotes saved from
    this channel yet".

Sketch:

```
💬 Quote #124
"I'm not saying it was aliens, but it was aliens."
— @dave · #general · Mar 3, 2025 · jump to message
saved by @shane
```

### Quotes: removing

- `/quote remove id:<number>` removes a quote.
- Only members with the "Manage Messages" permission may run it **(call:
  the owner said "admins"; Manage Messages lets moderators do it and server
  owners can adjust access in Discord's integration settings)**. The bot also
  checks the permission itself and does not rely on Discord hiding the command.
- The bot shows the quote and a confirm button, visible only to the caller.
  Confirming deletes the quote and its stored image files.
- Quote numbers are per server, start at 1, and are never reused after a
  removal.

Because `/quote` has a `remove` action as well as the show form, the command
shape is `/quote show [user] [id]` and `/quote remove id` if Discord does not
allow a bare `/quote` alongside a subcommand. The builder confirms which shape
Discord permits and prefers the bare `/quote` if possible **(call)**.

## Data

Per-server data in one SQLite file. Suggested shape, builder may refine:

- `quotes`: id, guild id, per-guild number, channel id, scope channel id (the
  parent channel when the message is in a thread), message id, author id,
  author display name at save time, text, message timestamp, saved-by id,
  saved-at timestamp. Unique on (guild id, number) and on message id.
- `quote_attachments`: quote id, position, kind (image or other), file name,
  content type, size, stored path (null for files that were not downloaded).
- `guild_counters`: guild id, last quote number issued.

Stored images live under `data/attachments/<guild id>/<quote id>/`.

## Repository layout

```
src/
  index.ts            startup: config, database, Discord client, feature loading
  config.ts           reads and validates environment settings
  db/                 connection and migrations
  core/               command registration, event routing, shared types
  features/
    weather/          command, Open-Meteo client, formatting, tests
    quotes/           commands, reaction handler, storage, formatting, tests
docs/
  README.md           index of the docs
  architecture.md     how the pieces fit, how to add a feature
  deployment.md       Proxmox and Docker Compose setup, backup, updating
  features/
    weather.md
    quotes.md
AGENTS.md
CLAUDE.md
```

- A feature is a folder that exports its commands and event handlers. The core
  discovers them from one explicit list, with no filesystem scanning
  **(call)**.
- Each feature keeps its logic (storage, API client, formatting) in plain
  functions that do not import discord.js, with a thin layer that adapts them
  to Discord. Tests target the plain functions. HTTP calls to Open-Meteo are
  faked in tests; the database is a temporary SQLite file.

## Documentation for agents

- **One markdown file per feature** in `docs/features/`, named after the
  feature. The owner asked for this so an agent can understand a command
  quickly. Each file covers: what the feature does, every command with its
  options, behavior rules and edge cases, permissions, data stored, external
  services, settings, and the source files involved.
- A change to a feature's behavior updates its doc in the same pull request.
  A new feature adds a new doc. This rule is written into `AGENTS.md`.
- **Both `AGENTS.md` and `CLAUDE.md`** exist, as the owner asked. `AGENTS.md`
  holds the content: project summary, commands to build/test/lint, layout,
  conventions, the docs rule, and how to add a feature. `CLAUDE.md` imports it
  with `@AGENTS.md` so the two cannot drift **(call)**.

## Settings

Read from environment variables, documented in `.env.example`:

- `DISCORD_TOKEN` (required)
- `QUOTE_EMOJI` (default 💬)
- `QUOTE_SCOPE` (`channel` or `server`, default `channel`)
- `DATA_DIR` (default `./data`)

The bot refuses to start with a clear message if the token is missing.

## Deployment

- A `Dockerfile` and a `compose.yaml`. The owner runs it with Docker Compose in
  a VM or container on Proxmox **(call)**.
- One mounted data folder holds the database and stored images. Backing up is
  copying that folder.
- Slash commands are registered with Discord at startup **(call)**.
- Updating is `git pull` then `docker compose up -d --build` **(call)**.
- `docs/deployment.md` covers creating the Discord application, enabling the
  Message Content intent, the invite link with the needed permissions, and the
  steps above.

## Quality gates

- GitHub Actions runs type-check, lint and tests on every pull request and on
  pushes to the main branch.
- Strict TypeScript; no `any` without a comment explaining why.

## Left to the builder

- Exact embed layout, colors and wording, within the sketches above.
- How stored images are attached when a quote is displayed.
- Weather condition wording and icons from Open-Meteo's weather codes.
- How GIF links (Tenor and similar) inside quote text are rendered.
- Table and column details, migration tooling, logging format.
- Whether `/quote` is bare or `/quote show`, per the note above.
