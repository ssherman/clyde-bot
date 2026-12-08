import {
  EmbedBuilder,
  InteractionContextType,
  MessageFlags,
  SlashCommandBuilder,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
} from 'discord.js';
import type { AppContext, Command } from '../../core/feature.js';
import type { FetchFn } from '../../core/http.js';
import type { TtlCache } from './cache.js';
import { formatWeather, placeLabel } from './format.js';
import { WeatherServiceError, fetchForecast, type Forecast } from './openMeteo.js';
import {
  PLACE_VALUE_PREFIX,
  placeChoiceValue,
  resolvePlace,
  searchPlacesByName,
} from './resolve.js';

export const NOT_FOUND = (input: string) => `Couldn't find a location matching "${input}".`;
export const NOT_FOUND_PLACE = "Couldn't find that location.";
export const UNAVAILABLE =
  'The weather service is unavailable right now. Please try again in a minute.';

export type WeatherReply =
  | { kind: 'ok'; title: string; body: string; footer: string }
  | { kind: 'private'; message: string };

const MAX_INPUT_ECHO = 80;
const MAX_CHOICE_NAME = 100;
const MIN_AUTOCOMPLETE_CHARS = 2;
/** Discord drops an autocomplete answer after 3 seconds; all searches share this budget. */
const AUTOCOMPLETE_TIMEOUT_MS = 2500;
const CACHE_TTL_MS = 10 * 60 * 1000;

export { CACHE_TTL_MS };

export async function getWeatherReply(
  deps: { fetch: FetchFn; cache: TtlCache<Forecast> },
  input: string,
): Promise<WeatherReply> {
  try {
    const place = await resolvePlace(deps.fetch, input);
    if (!place) {
      const trimmed = input.trim();
      return {
        kind: 'private',
        message: trimmed.startsWith(PLACE_VALUE_PREFIX)
          ? NOT_FOUND_PLACE
          : NOT_FOUND(trimmed.slice(0, MAX_INPUT_ECHO)),
      };
    }
    const key = `${place.latitude},${place.longitude}`;
    let forecast = deps.cache.get(key);
    if (!forecast) {
      forecast = await fetchForecast(deps.fetch, place);
      deps.cache.set(key, forecast);
    }
    return { kind: 'ok', ...formatWeather(place, forecast) };
  } catch (error) {
    if (error instanceof WeatherServiceError) return { kind: 'private', message: UNAVAILABLE };
    throw error;
  }
}

export async function getLocationChoices(
  fetchFn: FetchFn,
  typed: string,
): Promise<{ name: string; value: string }[]> {
  const query = typed.trim();
  if (query.length < MIN_AUTOCOMPLETE_CHARS) return [];
  try {
    const places = await searchPlacesByName(fetchFn, query, {
      count: 10,
      timeoutMs: AUTOCOMPLETE_TIMEOUT_MS,
    });
    return places.map((p) => ({
      name: placeLabel(p).slice(0, MAX_CHOICE_NAME),
      value: placeChoiceValue(p),
    }));
  } catch (error) {
    if (error instanceof WeatherServiceError) return [];
    throw error;
  }
}

export function createWeatherCommand(cache: TtlCache<Forecast>): Command {
  return {
    data: new SlashCommandBuilder()
      .setName('weather')
      .setDescription('Current conditions and a 5-day forecast')
      .setContexts(InteractionContextType.Guild)
      .addStringOption((option) =>
        option
          .setName('location')
          .setDescription('City and state, or a US zip code')
          .setRequired(true)
          .setAutocomplete(true)
          .setMaxLength(100),
      )
      .toJSON(),

    async execute(interaction: ChatInputCommandInteraction, ctx: AppContext) {
      await interaction.deferReply();
      const input = interaction.options.getString('location', true);
      const reply = await getWeatherReply({ fetch: ctx.fetch, cache }, input);
      if (reply.kind === 'ok') {
        await interaction.editReply({
          embeds: [
            new EmbedBuilder()
              .setTitle(reply.title)
              .setDescription(reply.body)
              .setFooter({ text: reply.footer }),
          ],
        });
        return;
      }
      await interaction.deleteReply();
      await interaction.followUp({
        content: reply.message,
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] },
      });
    },

    async autocomplete(interaction: AutocompleteInteraction, ctx: AppContext) {
      const typed = interaction.options.getFocused();
      await interaction.respond(await getLocationChoices(ctx.fetch, typed));
    },
  };
}
