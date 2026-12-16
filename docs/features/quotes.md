# Quotes

## Purpose

The quotes feature is a quote book for a server. A member reacts to a message with a chosen emote and the bot saves the message as a numbered quote, including its text and any images. Anyone can then bring a quote back with `/quote`, and moderators can delete quotes with `/quote-remove`. Quotes are kept separately for each server and numbered from 1 within that server.

## Saving a quote

Reacting to a message with the quote emote saves it. The emote is set by `QUOTE_EMOJI` (default `💬`). The bot acts only in servers, never in direct messages. Reactions added by bots are ignored. Other emotes are ignored without contacting Discord. For the quote emote the bot always loads the message fresh from Discord, so the quote holds the message as it is at that moment, with current image links.

Accepted written forms of the emote in `QUOTE_EMOJI`, with leading and trailing spaces ignored:

- A Unicode emoji such as `💬`. Invisible variation selectors are ignored on both sides, so `❤` and `❤️` match each other.
- A custom emote by name only: `party`.
- A custom emote with colons: `:party:`.
- A custom emote copied from Discord: `<:party:123456789012345678>`, or `<a:party:123456789012345678>` for an animated one.

For custom emotes only the name is compared, ignoring upper and lower case. The id in the configured value is not checked, so any custom emote with that name, from any server, triggers a save.

Who and what can be quoted:

- Any message in a server channel or thread can be quoted by any member who can react to it. Messages from bots, webhooks and Discord system messages cannot be quoted.
- The message needs some text or at least one attachment or sticker. A message with neither is not saved.
- One message becomes at most one quote. Reacting to an already-quoted message does nothing, and two reactions arriving at the same moment still produce one quote. A rejected reaction does not use up a quote number.
- Each quote-emote reaction counts towards the member's [rate limit](#rate-limit). Over the limit it is ignored without a reply; the member can remove the reaction and add it again later.

When a message is saved, the bot replies to it with `Saved as quote #<number>.` The reply never pings anyone. If some images could not be stored, it adds ` 1 image could not be saved.` or ` <n> images could not be saved.` If the message was deleted while it was being saved, the text is sent to the channel as a plain message instead of a reply. If sending it fails, the quote stays saved and the failure is logged with the server id and quote number.

What is stored: the message text, the author's id and display name at that moment, the channel the message was in, the time it was written, who reacted to save it, when it was saved, and the list of attachments. Images are downloaded and kept on disk. Other files (anything that is not a PNG, JPEG, GIF or WebP) are kept as a filename only and shown as `📎 <filename>` when the quote is displayed. Stickers are saved as images (animated GIF stickers as GIF, others as PNG); Lottie stickers are skipped.

Image limits:

- At most 4 images are stored per quote. Further images are recorded by name only and shown as `🖼️ <filename> (not saved)`. This is not counted as a failure.
- Each image may be at most 10 MB (`10 * 1024 * 1024` bytes), checked against the size Discord reports and again while downloading. Each download times out after 15 seconds.
- An image that is too large, cannot be downloaded or cannot be written to disk is shown as `🖼️ <filename> (not saved)` and is counted in the `could not be saved` wording above. Each such failure is logged with the image's position in the message and the reason (the HTTP status or error). The log shows only the host and path of the image link, never its signed query string.

Editing or deleting the original message afterwards does not change the quote. The quote keeps the text and images as they were when it was saved.

## Commands

Both commands work only in servers.

### `/quote`

`/quote [user:<member>] [id:<number>]` shows one saved quote. The reply is public when everyone in the channel may see the quote, and visible only to the person asking when just they may (see [Who can see a quote](#who-can-see-a-quote)). The bot first acknowledges the command (Discord shows that it is thinking), then fills in the quote, because looking up the author and uploading images can take longer than Discord's 3 second limit.

- `id` (optional, whole number, at least 1): show exactly that quote number, if the person asking may see it.
- `user` (optional, member): pick a random quote written by that member.
- With neither option, a random quote is chosen. With both, `id` wins and `user` is ignored.

The embed is titled `💬 Quote #<number>`. It holds the quoted text, then a line for each non-image file (file names have Markdown characters escaped, so they show as written, and a name longer than 60 characters is cut with `…`; the full name stays in the database), then the attribution: the author (a mention if they are still in the server, otherwise their saved name), the channel, the date, a `jump to message` link and `saved by` with the person who reacted. Stored images appear as a gallery of embeds sharing the jump link. Images whose files are missing on disk are skipped. Nothing in the reply can ping anyone. Long text is cut with `…` to fit the 4096 character embed limit.

Replies that only the person who ran the command sees:

- Unknown id, or a quote the person may not see: `Quote #<id> doesn't exist, or it's from a channel you can't see.` The wording is the same for both, so it does not reveal that a hidden quote exists.
- Over the rate limit: `You're doing that too fast. Try again in <n> seconds.`
- No quotes with `QUOTE_SCOPE=channel` and no `user`: `No quotes saved from this channel yet.`
- No quotes with `QUOTE_SCOPE=server` and no `user`: `No quotes saved in this server yet.`
- No quotes for a member: `No quotes from <@member> in this channel yet.` or `... in this server yet.`

For a random pick, a public "thinking" message shows briefly and is removed before one of the "no quotes" replies is sent. Those replies also appear when quotes exist but none may be shown in this channel.

### `/quote-remove`

`/quote-remove id:<number>` removes a quote. `id` is required and at least 1.

1. Without the Manage Messages permission the reply is `You need the Manage Messages permission to remove quotes.`
2. If the number does not exist in this server the reply is `Quote #<id> doesn't exist.`
3. Otherwise the bot acknowledges the command privately and then shows a preview of the quote, with its images, and two buttons: `Remove quote` and `Cancel`. If the moderator can't read the channel the quote came from, or it no longer exists, the preview is replaced by `Quote #<id> is from a channel you can't see, or one that no longer exists, so its content isn't shown.` They can still remove it.
4. Only the member who ran the command can press the buttons, and the bot waits 60 seconds.
5. `Remove quote` deletes the quote and its stored images, and the message becomes `Removed quote #<id>.` If someone else removed it in the meantime the message is `Quote #<id> was already removed.`
6. `Cancel`, or no answer within 60 seconds, leaves the quote alone and the message becomes `Quote #<id> was not removed.`
7. If removing fails with an unexpected error after `Remove quote` is pressed, the error is logged and the message becomes `Something went wrong. Quote #<id> was not removed.`

Every message in this flow is visible only to the moderator and cannot ping anyone. The quote is removed from the database first. If deleting the image files then fails, the error is logged and the quote stays removed.

Quote numbers are not reused. Removing quote #5 leaves a gap; the next saved quote still gets the next unused number.

## Scope

`QUOTE_SCOPE` controls which quotes `/quote` picks from when no `id` is given.

- `channel` (default): only quotes saved from the channel where the command is run. A thread counts as its parent channel, both when saving and when running `/quote`, so quotes from a thread and from its parent channel are shared. If the channel `/quote` runs in is not in the bot's cache, the bot fetches it from Discord to find a thread's parent; only if that fails is the command's channel used as is.
- `server`: quotes from every channel in the server.

An `id` looks the quote up across the whole server and ignores scope. Scope only narrows random picks; it is not what keeps private quotes private. The next section is, and it applies in both modes.

## Who can see a quote

A quote is only as visible as the channel it came from. Each time `/quote` runs, the bot checks the current permissions of that channel:

- **Everyone who can see the current channel can also read the quote's channel:** the quote is shown publicly.
- **Only the person asking can read it:** `/quote id:` shows it to them alone. It is never a random pick, so a moderator can't post a private quote to an open channel by accident.
- **The person asking can't read it:** the quote is treated as if it didn't exist.

Details:

- In the channel a quote came from, it is always shown publicly. Quoting a message makes it available to that channel, including to people who joined later or can't read its history.
- Reading another channel means having both View Channel and Read Message History, and also Connect for the text chat of a voice channel.
- A public thread follows its parent channel. A private thread can be read only by people in it and by those with Manage Threads, so its quotes do not appear in the parent channel.
- "Everyone" is judged from roles, plus anyone given or refused access by name, because the bot has no list of the server's members. If the quote's channel refuses access to a role (for example a Muted role), the quote is treated as private outside it, unless both channels have the same visibility settings.
- If the channel was deleted, or the thread was deleted or the bot can no longer open it, nothing can be checked and the quote is hidden from everyone, administrators included. It stays in the database, and a moderator can still remove it by number.

## Rate limit

Each person may do `RATE_LIMIT_ACTIONS` things (default 5) in any `RATE_LIMIT_SECONDS` (default 30). One count per person covers `/quote`, `/weather` and quote-emote reactions, across all servers. Refused attempts do not extend the wait. `/quote-remove` is exempt, so moderators can clear many quotes in a row. Counts are kept in memory and reset when the bot restarts.

## Permissions

`/quote-remove` is limited to members with the Manage Messages permission. The bot declares this as the command's default permission and also checks it again when the command runs. A server owner can change who may use the command under Server Settings → Integrations, by opening this bot and editing the permissions for `/quote-remove`. `/quote` and saving by reaction are open to every member.

## Privacy

The bot keeps the quoted text and a copy of the images after the original message is deleted or edited. The copy stays until a moderator removes the quote with `/quote-remove`. Until then it can be shown to people who can read the channel it came from, as described in [Who can see a quote](#who-can-see-a-quote).

## Settings

Environment variables:

- `QUOTE_EMOJI`: the emote that saves a message. Default `💬`. See the accepted forms under Saving a quote.
- `QUOTE_SCOPE`: `channel` or `server`. Default `channel`. Any other value stops the bot at startup with an error.
- `RATE_LIMIT_ACTIONS`: how many actions each person may take per window. Default `5`; `0` turns the limit off.
- `RATE_LIMIT_SECONDS`: the length of that window in seconds, at least 1. Default `30`.
- `DATA_DIR`: the folder for the database and stored images. Default `./data`.

## Data stored

The SQLite database is `<DATA_DIR>/clyde.db`. The quote tables are:

- `guild_counters`: one row per server (`guild_id`, `last_number`), the last quote number handed out. This is why numbers are never reused.
- `quotes`: one row per quote, with its internal `id`, `guild_id`, `number` (unique within the server), `channel_id`, `scope_channel_id` (the parent channel for threads), `message_id` (unique), `author_id`, `author_name`, `content`, `message_timestamp`, `saved_by_id` and `saved_at`.
- `quote_attachments`: one row per attachment, with `quote_id`, `position`, `kind` (`image` or `file`), `filename`, `content_type`, `size` and `stored_path`. `stored_path` is `NULL` when no copy was kept. Rows are deleted together with their quote.

Stored images are written under `<DATA_DIR>/attachments/<guild id>/<message id>/<position>.<ext>`, where `position` is the attachment's place in the message and `ext` is `png`, `jpg`, `gif` or `webp`. Removing a quote deletes that message's folder.

## Discord requirements

- The Message Content privileged intent must be enabled for the bot in the Discord Developer Portal. The bot requests it when connecting, so if it is not enabled Discord refuses the connection (gateway close code 4014, "Disallowed intents") and the bot fails to start with `Error: Used disallowed intents`. See [deployment](../deployment.md).
- Gateway intents the bot requests: Guilds, Guild Message Reactions and Message Content.
- Partials enabled: Message, Channel and Reaction, so reactions on messages sent before the bot started are still seen.
- Bot permissions in the channels where it is used: View Channels, Send Messages, Send Messages in Threads, Read Message History, Embed Links, Attach Files. Send Messages in Threads is needed for the `Saved as quote` reply to a message in a thread.

## Source files

- `src/features/quotes/store.ts`: the quote store (`createQuoteStore`) over the three tables, with save, lookup by message or number, random pick and removal.
- `src/features/quotes/attachments.ts`: image rules and limits, downloading and writing images, and deleting a quote's folder.
- `src/features/quotes/capture.ts`: emote matching, thread-to-parent scope, and the capturer that decides whether a message is saved and builds the `Saved as quote` reply.
- `src/features/quotes/reactionHandler.ts`: listens for reactions, checks the emote, fetches the message fresh and hands it to the capturer, then sends the `Saved` reply.
- `src/features/quotes/select.ts`: chooses which quote `/quote` shows, including the id-wins rule, scope, skipping quotes not everyone may see, and the empty-result messages.
- `src/features/quotes/commandAccess.ts`: decides from Discord's permissions who may see a quote in the current channel.
- `src/features/quotes/format.ts`: builds the quote title, body and attribution, and the no-ping message policy.
- `src/features/quotes/commandQuote.ts`: the `/quote` command and the reply payload shared with the removal preview.
- `src/features/quotes/remove.ts`: `removeQuote` and the exact removal messages.
- `src/features/quotes/commandRemove.ts`: the `/quote-remove` command with its permission check and confirmation buttons.
- `src/features/quotes/index.ts`: creates the single store per process and exports the feature registered in `src/features/index.ts`.
