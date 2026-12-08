import type { AppContext, Feature } from '../../core/feature.js';
import { createQuoteCommand } from './commandQuote.js';
import { createRemoveCommand } from './commandRemove.js';
import { registerReactionHandler } from './reactionHandler.js';
import { createQuoteStore, type QuoteStore } from './store.js';

function createQuotesFeature(): Feature {
  // One store per process, created from the database on first use so that `commands` can be
  // listed before `register` runs.
  let store: QuoteStore | undefined;
  const getStore = (ctx: AppContext): QuoteStore => (store ??= createQuoteStore(ctx.db));

  return {
    name: 'quotes',
    commands: [createQuoteCommand(getStore), createRemoveCommand(getStore)],
    register(client, ctx) {
      registerReactionHandler(client, ctx, getStore(ctx));
    },
  };
}

export const quotesFeature: Feature = createQuotesFeature();
