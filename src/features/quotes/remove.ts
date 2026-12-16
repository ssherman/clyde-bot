import { deleteStoredAttachments } from './attachments.js';
import type { Quote, QuoteStore } from './store.js';

export const NEEDS_PERMISSION = 'You need the Manage Messages permission to remove quotes.';

export type RemovalOutcome =
  'no-permission' | 'not-found' | 'removed' | 'already-removed' | 'not-removed' | 'failed';

/** The text shown to the moderator for each way the removal flow can end. */
export function removalMessage(outcome: RemovalOutcome, number: number): string {
  switch (outcome) {
    case 'no-permission':
      return NEEDS_PERMISSION;
    case 'not-found':
      return `Quote #${number} doesn't exist.`;
    case 'removed':
      return `Removed quote #${number}.`;
    case 'already-removed':
      return `Quote #${number} was already removed.`;
    case 'not-removed':
      return `Quote #${number} was not removed.`;
    case 'failed':
      return `Something went wrong. Quote #${number} was not removed.`;
  }
}

/** Shown instead of the preview when the moderator can't read the channel the quote came from. */
export function hiddenPreview(number: number): string {
  return `Quote #${number} is from a channel you can't see, or one that no longer exists, so its content isn't shown.`;
}

export interface RemoveDeps {
  store: QuoteStore;
  dataDir: string;
  /** Deletes a quote's stored files. Defaults to `deleteStoredAttachments`; injectable for tests. */
  deleteFiles?: (dataDir: string, quote: Quote) => Promise<void>;
}

/**
 * Removes the quote row, then its stored files. A failure deleting files is logged and does not
 * undo the removal. Returns the removed quote, or null when there is no such quote in the guild.
 */
export async function removeQuote(
  deps: RemoveDeps,
  guildId: string,
  number: number,
): Promise<Quote | null> {
  const removed = deps.store.remove(guildId, number);
  if (removed === null) return null;
  try {
    await (deps.deleteFiles ?? deleteStoredAttachments)(deps.dataDir, removed);
  } catch (error) {
    console.error(`Failed to delete stored files for quote #${number} in guild ${guildId}:`, error);
  }
  return removed;
}
