import type { Db } from '../../db/database.js';

export interface NewAttachment {
  kind: 'image' | 'file';
  filename: string;
  contentType: string | null;
  size: number;
  /** Relative to DATA_DIR. */
  storedPath: string | null;
}

export interface QuoteAttachment extends NewAttachment {
  position: number;
}

export interface NewQuote {
  guildId: string;
  channelId: string;
  scopeChannelId: string;
  messageId: string;
  authorId: string;
  authorName: string;
  content: string;
  messageTimestamp: number;
  savedById: string;
  savedAt: number;
  attachments: NewAttachment[];
}

export interface Quote extends Omit<NewQuote, 'attachments'> {
  id: number;
  number: number;
  attachments: QuoteAttachment[];
}

export interface QuoteFilter {
  guildId: string;
  scopeChannelId?: string;
  authorId?: string;
  /** Source channels and threads to leave out. */
  excludeChannelIds?: string[];
}

export interface QuoteStore {
  /** Returns null when the message is already quoted; no number is consumed. */
  save(quote: NewQuote): Quote | null;
  findByMessageId(messageId: string): Quote | null;
  getByNumber(guildId: string, number: number): Quote | null;
  random(filter: QuoteFilter): Quote | null;
  /** Returns the removed quote, with its attachments as they were. */
  remove(guildId: string, number: number): Quote | null;
}

interface QuoteRow {
  id: number;
  guild_id: string;
  number: number;
  channel_id: string;
  scope_channel_id: string;
  message_id: string;
  author_id: string;
  author_name: string;
  content: string;
  message_timestamp: number;
  saved_by_id: string;
  saved_at: number;
}

interface AttachmentRow {
  position: number;
  kind: 'image' | 'file';
  filename: string;
  content_type: string | null;
  size: number;
  stored_path: string | null;
}

export function createQuoteStore(db: Db): QuoteStore {
  const selectByMessage = db.prepare('SELECT * FROM quotes WHERE message_id = ?');
  const selectByNumber = db.prepare('SELECT * FROM quotes WHERE guild_id = ? AND number = ?');
  const selectAttachments = db.prepare(
    'SELECT position, kind, filename, content_type, size, stored_path FROM quote_attachments WHERE quote_id = ? ORDER BY position',
  );
  const selectRandom = db.prepare(
    `SELECT * FROM quotes
     WHERE guild_id = @guildId
       AND (@scopeChannelId IS NULL OR scope_channel_id = @scopeChannelId)
       AND (@authorId IS NULL OR author_id = @authorId)
       AND channel_id NOT IN (SELECT value FROM json_each(@excludeChannelIds))
     ORDER BY RANDOM() LIMIT 1`,
  );
  const bumpCounter = db.prepare(
    `INSERT INTO guild_counters (guild_id, last_number) VALUES (?, 1)
     ON CONFLICT (guild_id) DO UPDATE SET last_number = last_number + 1
     RETURNING last_number`,
  );
  const insertQuote = db.prepare(
    `INSERT INTO quotes (guild_id, number, channel_id, scope_channel_id, message_id, author_id, author_name,
       content, message_timestamp, saved_by_id, saved_at)
     VALUES (@guildId, @number, @channelId, @scopeChannelId, @messageId, @authorId, @authorName,
       @content, @messageTimestamp, @savedById, @savedAt)`,
  );
  const insertAttachment = db.prepare(
    `INSERT INTO quote_attachments (quote_id, position, kind, filename, content_type, size, stored_path)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const deleteQuote = db.prepare('DELETE FROM quotes WHERE id = ?');

  function hydrate(row: QuoteRow | undefined): Quote | null {
    if (!row) return null;
    const attachments = (selectAttachments.all(row.id) as AttachmentRow[]).map(
      (a): QuoteAttachment => ({
        position: a.position,
        kind: a.kind,
        filename: a.filename,
        contentType: a.content_type,
        size: a.size,
        storedPath: a.stored_path,
      }),
    );
    return {
      id: row.id,
      number: row.number,
      guildId: row.guild_id,
      channelId: row.channel_id,
      scopeChannelId: row.scope_channel_id,
      messageId: row.message_id,
      authorId: row.author_id,
      authorName: row.author_name,
      content: row.content,
      messageTimestamp: row.message_timestamp,
      savedById: row.saved_by_id,
      savedAt: row.saved_at,
      attachments,
    };
  }

  function findByMessageId(messageId: string): Quote | null {
    return hydrate(selectByMessage.get(messageId) as QuoteRow | undefined);
  }

  function getByNumber(guildId: string, number: number): Quote | null {
    return hydrate(selectByNumber.get(guildId, number) as QuoteRow | undefined);
  }

  const saveTx = db.transaction((quote: NewQuote): number | null => {
    if (selectByMessage.get(quote.messageId)) return null;
    const { last_number: number } = bumpCounter.get(quote.guildId) as { last_number: number };
    const { attachments, ...fields } = quote;
    const { lastInsertRowid } = insertQuote.run({ ...fields, number });
    const id = Number(lastInsertRowid);
    attachments.forEach((a, position) => {
      insertAttachment.run(id, position, a.kind, a.filename, a.contentType, a.size, a.storedPath);
    });
    return id;
  });

  const removeTx = db.transaction((guildId: string, number: number): Quote | null => {
    const quote = getByNumber(guildId, number);
    if (!quote) return null;
    deleteQuote.run(quote.id); // attachments go via ON DELETE CASCADE
    return quote;
  });

  return {
    save(quote) {
      const id = saveTx(quote);
      if (id === null) return null;
      return hydrate(
        db.prepare('SELECT * FROM quotes WHERE id = ?').get(id) as QuoteRow | undefined,
      );
    },
    findByMessageId,
    getByNumber,
    random(filter) {
      return hydrate(
        selectRandom.get({
          guildId: filter.guildId,
          scopeChannelId: filter.scopeChannelId ?? null,
          authorId: filter.authorId ?? null,
          excludeChannelIds: JSON.stringify(filter.excludeChannelIds ?? []),
        }) as QuoteRow | undefined,
      );
    },
    remove: (guildId, number) => removeTx(guildId, number),
  };
}
