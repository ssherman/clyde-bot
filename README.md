# clyde-bot

A self-hosted Discord bot, written in TypeScript with discord.js, that does two things.

- **Weather.** `/weather location:<city and state, or US zip code>` shows current conditions and a 5-day forecast, with place suggestions as you type.
- **Quote book.** React to any message with the quote emote (default `💬`) and the bot saves it, with its images, as a numbered quote for that server.

## Commands

| Command                        | What it does                                                                  |
| ------------------------------ | ----------------------------------------------------------------------------- |
| `/weather location:<text>`     | Current weather and forecast for a place.                                     |
| `/quote [user:<member>] [id:]` | Shows a random quote, a random quote by a member, or a specific quote number. |
| `/quote-remove id:<number>`    | Removes a quote after confirmation. Requires the Manage Messages permission.  |

## Quick start

You need a Discord bot token and either Docker with Compose or a Proxmox host (the deployment guide also covers a minimal container that runs without Docker). Follow [docs/deployment.md](docs/deployment.md) to create the bot, invite it to your server, and start it with `docker compose up -d --build`.

## Development

Requires Node 24 or newer.

```sh
npm install
cp .env.example .env   # set DISCORD_TOKEN
npm run dev            # run from source with auto-reload
npm run check          # typecheck, lint, format check, tests
npm run build          # compile to dist/
```

More detail is in [docs/README.md](docs/README.md). Coding agents should start with [AGENTS.md](AGENTS.md).

## Weather data

Weather data is provided by [Open-Meteo.com](https://open-meteo.com/), used without an API key under its free tier, which is for non-commercial use only. Every weather reply credits Open-Meteo. If you run the bot commercially, you need an Open-Meteo commercial plan.

## License

MIT. See [LICENSE](LICENSE).
