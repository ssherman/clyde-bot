# Deployment

These steps run the bot with Docker Compose on a home server, for example a Proxmox VM or container with Docker installed.

## 1. Create the Discord application

1. Open the Discord Developer Portal, create a new application, and open its **Bot** page.
2. Add a bot if there is none, then use **Reset Token** to copy the token. Keep it secret; anyone with it controls the bot.

## 2. Enable the Message Content intent

On the **Bot** page, under Privileged Gateway Intents, turn on **Message Content Intent** and save. The bot asks Discord for this intent when it connects. If the toggle is off, Discord refuses the connection (gateway close code 4014, "Disallowed intents") and the bot does not start; see Troubleshooting below.

## 3. Invite the bot to a server

On the **OAuth2** page, use the URL generator:

- Scopes: `bot` and `applications.commands`.
- Bot permissions: View Channels, Send Messages, Send Messages in Threads, Read Message History, Embed Links, Attach Files.

Open the generated URL and pick the server. Repeat for each server.

## 4. Run the bot

On the machine that will host it:

```sh
git clone <your-fork-or-repo-url> clyde-bot
cd clyde-bot
cp .env.example .env
# edit .env and set DISCORD_TOKEN
mkdir data && sudo chown 1000:1000 data
docker compose up -d --build
```

The container runs as uid 1000, so the `data` folder must be owned by that user. The folder holds the database and stored images and is mounted at `/data` in the container. The other settings (`QUOTE_EMOJI`, `QUOTE_SCOPE`) are in `.env.example`; `DATA_DIR` in `.env` is ignored by the container, because `compose.yaml` fixes it to `/data`.

When the bot is ready it registers its slash commands with Discord. They can take a few minutes to appear the first time.

On the first run, check the logs (below) for the `Logged in as` line. If it is missing, see Troubleshooting.

## 5. Operate

- Follow the logs: `docker compose logs -f`. A line such as `Logged in as <bot name> in 1 guild(s)` means it started.
- Update: `git pull && docker compose up -d --build`.
- Stop: `docker compose down`. The `data` folder is kept.
- Back up: stop the bot with `docker compose stop`, copy the `data` folder, then `docker compose start`. Copying while it runs gives a point-in-time copy that may miss the newest writes, because SQLite keeps recent changes in a `-wal` file; copy the whole folder, including that file.

## 6. Troubleshooting

- **The log shows `Error: Used disallowed intents` and the bot exits.** Discord closed the connection with code 4014 because the Message Content intent is not enabled for this bot. With `restart: unless-stopped` the container keeps restarting and printing the same error. Turn the intent on as in step 2, then run `docker compose restart`.
- **The log shows `DISCORD_TOKEN is required` (or another setting error) and the bot exits.** Set the value in `.env` and run `docker compose up -d`.

## 7. Use a custom quote emote

By default a quote is saved by reacting with `💬`. To use a custom emote, upload an emote with the same name to each server, and set `QUOTE_EMOJI` in `.env` to that name (for example `QUOTE_EMOJI=quote`). Only the name is compared. Apply the change with `docker compose up -d`. See [the quotes document](features/quotes.md) for the accepted forms.
