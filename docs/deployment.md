# Deployment

These steps run the bot with Docker Compose on a home server, for example a Proxmox VM or container with Docker installed. Sections 1 to 3 apply to every setup. If you would rather not run Docker, section 8 describes a smaller alternative: an Alpine Linux container on Proxmox that runs the bot directly under Node.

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

The **Bot Permissions** checkboxes on the **Bot** page are only a calculator; they save nothing and do not grant anything. Permissions are granted by the invite URL. You can also write that URL by hand, replacing `<application-id>` with the Application ID from the **General Information** page:

```text
https://discord.com/oauth2/authorize?client_id=<application-id>&scope=bot+applications.commands&permissions=274878024704
```

`274878024704` is the sum of the six permissions listed above. The bot shows as offline until it is running.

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

The container runs as uid 1000, so the `data` folder must be owned by that user. The folder holds the database and stored images and is mounted at `/data` in the container. The other settings (`QUOTE_EMOJI`, `QUOTE_SCOPE`, `RATE_LIMIT_ACTIONS`, `RATE_LIMIT_SECONDS`) are in `.env.example`; `DATA_DIR` in `.env` is ignored by the container, because `compose.yaml` fixes it to `/data`.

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

- **The slash commands do not appear when you type `/`.** If the log has the `Logged in as` line, the commands are registered and your Discord client has not picked them up yet: reload it (`Ctrl+R` on desktop, or fully close and reopen the mobile app). If the log instead shows `Failed to register commands:`, the bot is connected but Discord rejected the registration; the lines after it say why. Commands work only inside a server, not in direct messages, and members need the **Use Application Commands** permission in the channel.

## 7. Use a custom quote emote

By default a quote is saved by reacting with `💬`. To use a custom emote, upload an emote with the same name to each server, and set `QUOTE_EMOJI` in `.env` to that name (for example `QUOTE_EMOJI=quote`). Only the name is compared. Apply the change with `docker compose up -d`. See [the quotes document](features/quotes.md) for the accepted forms.

## 8. Alternative: a minimal Proxmox container without Docker

This runs the bot in an unprivileged Alpine Linux LXC container, directly under Node as an OpenRC service. There is no Docker daemon, so the whole container idles at about 40 MB of memory and 100 MB of disk. The bot only makes outbound connections; no ports need to be opened.

The build happens on your own machine, which needs Node 24, the repository checked out, and SSH access as root to the Proxmox host. `scripts/deploy-lxc.sh` copies the compiled code into the container and installs only the runtime dependencies there.

1. On the Proxmox host, download an Alpine template (3.24 or newer, which packages Node 24) and create the container. Replace the template file name with the one `pveam available --section system` lists, `100` with a free container id, and the storage and bridge names with yours:

   ```sh
   pveam update
   pveam download local alpine-3.24-default_<date>_amd64.tar.xz
   pct create 100 local:vztmpl/alpine-3.24-default_<date>_amd64.tar.xz \
     --hostname clyde-bot --unprivileged 1 --ostype alpine \
     --cores 1 --cpuunits 50 --memory 512 --swap 0 \
     --rootfs local-zfs:2 \
     --net0 name=eth0,bridge=vmbr0,ip=dhcp \
     --onboot 1 --start 1
   ```

   `--memory` is a ceiling, not a reservation. `--cpuunits 50` gives the container half the default CPU weight, so it yields to heavier workloads on the same host. The 2 GB disk holds the system, the bot and the saved quote images; raise it later with `pct resize 100 rootfs +2G` if the quote book grows.

2. From your machine, in the repository, install the bot into the container:

   ```sh
   scripts/deploy-lxc.sh root@<proxmox-host> 100
   ```

   The first run stops after installing, because there is no settings file yet.

3. Create the settings file inside the container. On your machine, copy `.env.example` to `.env`, set `DISCORD_TOKEN`, set `DATA_DIR=/var/lib/clyde-bot`, then send it over without leaving a copy on the Proxmox host:

   ```sh
   ssh root@<proxmox-host> 'pct exec 100 -- sh -c "umask 077; cat > /opt/clyde-bot/.env; chown root:clyde /opt/clyde-bot/.env; chmod 640 /opt/clyde-bot/.env"' < .env
   ```

4. Start it and check the log for the `Logged in as` line:

   ```sh
   ssh root@<proxmox-host> 'pct exec 100 -- rc-service clyde-bot start'
   ssh root@<proxmox-host> 'pct exec 100 -- tail -n 20 /var/log/messages'
   ```

Where things live in the container:

- `/opt/clyde-bot`: the compiled bot, its runtime dependencies and `.env` (readable only by root and the `clyde` group).
- `/var/lib/clyde-bot`: the database `clyde.db` and the `attachments` folder. This is the only directory to back up.
- `/etc/init.d/clyde-bot`: the service, installed from `deploy/lxc/clyde-bot.initd`. It runs as the unprivileged user `clyde`, restarts the bot five seconds after a crash, and starts it at boot once the network has a default route.
- `/var/log/messages`: the bot's output, tagged `clyde-bot`. BusyBox syslog keeps the file small by rotating it.

To operate it:

- Update: pull the new code on your machine and run `scripts/deploy-lxc.sh root@<proxmox-host> 100` again. It rebuilds, replaces the code, and restarts the service. `.env` and the data directory are left alone.
- Stop, start or restart: `pct exec 100 -- rc-service clyde-bot stop` (or `start`, `restart`) on the Proxmox host.
- Back up: `pct exec 100 -- tar czf - -C /var/lib clyde-bot > clyde-bot-data.tar.gz` on the Proxmox host, or include the container in a Proxmox backup job.

Run only one copy of the bot per token. Two running copies both answer every command and both save every quote.
