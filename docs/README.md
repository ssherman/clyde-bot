# Documentation

- [Architecture](architecture.md): how the bot starts up, the `Feature` and `Command` contracts, the database, and error handling.
- [Deployment](deployment.md): creating the Discord application and running the bot with Docker Compose.

Feature documents (one per feature, kept in step with the code):

- [Weather](features/weather.md): the `/weather` command.
- [Quotes](features/quotes.md): saving quotes by reaction, `/quote` and `/quote-remove`.

Background: the original [design document](superpowers/specs/2026-12-08-clyde-bot-design.md). It records intent at the time of writing; the documents above describe the current behavior.
