# Weather

## Purpose

The weather feature lets anyone in a server look up the current conditions and a 5-day forecast for a place. It answers the `/weather` slash command with a single embed.

## Command

`/weather location:<text>`

- `location` (required, text, at most 100 characters): a city and state, or a US zip code. While the user types, the bot suggests up to 10 matching places once at least 2 characters have been entered. Each suggestion is labelled like `Portland, Maine, US`. Choosing a suggestion sends the value `place:<id>`, which names that exact place. Discord waits only 3 seconds for suggestions, so the searches behind them share a 2.5 second limit; if Open-Meteo is slower, no suggestions are shown.

The command works only in servers, not in direct messages.

## Behavior

Resolving the location:

1. A value of the form `place:<digits>` (what autocomplete produces) is looked up directly by its Open-Meteo place id.
2. A 5-digit value such as `04101` is treated as a US zip code and searched with the country restricted to the US.
3. Anything else is searched as free text. Up to 10 results are considered, and the first one in the US is used. If none is in the US, the first result is used.
   Open-Meteo finds `Portland, Maine` and `Portland, ME` but nothing for `Portland Maine`. So when a search finds nothing and the text has spaces but no comma, it is searched again with a comma before the last word (`Portland, Maine`). If that also finds nothing and the text has at least three words, it is searched once more with the comma before the last two words (`Concord, New Hampshire`). That is at most two extra searches, and the US rule above applies to whichever search finds results. Autocomplete suggestions use the same retries.
4. A blank value resolves to nothing.

Units: temperatures are shown in Fahrenheit first with Celsius in brackets, both rounded to whole numbers, for example `72°F (22°C)`. Wind speed is in miles per hour.

The reply is a public embed. Its title is `Weather for <place>` (for example `Weather for Portland, Maine, US`). The description shows:

- the current temperature, feels-like temperature and conditions;
- humidity and wind speed with a compass direction;
- today's high, low and chance of precipitation;
- one line for each of the next 5 days with conditions, high and low, and chance of precipitation.

The footer reads `Weather data by Open-Meteo.com`.

The bot acknowledges the command immediately and fills in the answer afterwards, because Open-Meteo can take more than 3 seconds.

Private error cases: these are shown only to the person who ran the command, as an ephemeral message that cannot ping anyone.

- No place matches: `Couldn't find a location matching "<input>".` The input is cut to 80 characters. If the value was a `place:` value, the message is `Couldn't find that location.` An unknown place id counts as no match: Open-Meteo answers it with HTTP 400 or 404.
- Open-Meteo fails, times out or returns an unusable response (including any other HTTP error from the lookup by id): `The weather service is unavailable right now. Please try again in a minute.` A single place in a search result that is missing required fields is skipped; the other results are still used.

Any other unexpected error is handled by the shared command router. Because the command was already acknowledged publicly, its generic error message is public too.

Each `/weather` counts towards the per-person rate limit shared with the quotes feature (default 5 actions in 30 seconds, set by `RATE_LIMIT_ACTIONS` and `RATE_LIMIT_SECONDS`). Over the limit, only the person asking sees `You're doing that too fast. Try again in <n> seconds.` Autocomplete suggestions are not counted.

Caching: forecasts are kept in memory for 10 minutes, keyed by the place's latitude and longitude. A repeat request for the same place within 10 minutes makes no forecast call. The cache is lost when the bot restarts. Place lookups are not cached.

## External services

Open-Meteo, with no API key:

- Geocoding: `https://geocoding-api.open-meteo.com/v1/search` (find places by name or zip) and `https://geocoding-api.open-meteo.com/v1/get` (find a place by id).
- Forecast: `https://api.open-meteo.com/v1/forecast`.

The free tier is for non-commercial use and allows roughly 10,000 calls per day. Attribution is required, which is why every weather reply carries the footer `Weather data by Open-Meteo.com`. Each request times out after 5 seconds, except the autocomplete searches, which share 2.5 seconds.

## Settings

None. The feature uses no environment variables.

## Data stored

None. Nothing is written to the database or to disk. Only the in-memory forecast cache described above exists.

## Source files

- `src/features/weather/openMeteo.ts`: Open-Meteo client with place search, lookup by id and forecast fetch, plus the `WeatherServiceError` type.
- `src/features/weather/resolve.ts`: turns the user's `location` value into a place using the rules above, including the comma retries shared with autocomplete, and builds the `place:<id>` autocomplete values.
- `src/features/weather/format.ts`: builds the embed title, body and footer, including temperature, wind and weather-code text.
- `src/features/weather/cache.ts`: small in-memory cache whose entries expire after a set time.
- `src/features/weather/command.ts`: the `/weather` command, its reply logic and autocomplete.
- `src/features/weather/index.ts`: creates the 10-minute cache and exports the feature registered in `src/features/index.ts`.
