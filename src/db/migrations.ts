export const migrations: readonly { id: number; sql: string }[] = [
  {
    id: 1,
    sql: `
CREATE TABLE guild_counters (guild_id TEXT PRIMARY KEY, last_number INTEGER NOT NULL);
CREATE TABLE quotes (
  id INTEGER PRIMARY KEY,
  guild_id TEXT NOT NULL, number INTEGER NOT NULL,
  channel_id TEXT NOT NULL, scope_channel_id TEXT NOT NULL,
  message_id TEXT NOT NULL UNIQUE,
  author_id TEXT NOT NULL, author_name TEXT NOT NULL,
  content TEXT NOT NULL,
  message_timestamp INTEGER NOT NULL,
  saved_by_id TEXT NOT NULL, saved_at INTEGER NOT NULL,
  UNIQUE (guild_id, number)
);
CREATE INDEX quotes_scope ON quotes (guild_id, scope_channel_id);
CREATE INDEX quotes_author ON quotes (guild_id, author_id);
CREATE TABLE quote_attachments (
  quote_id INTEGER NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('image','file')),
  filename TEXT NOT NULL, content_type TEXT, size INTEGER NOT NULL,
  stored_path TEXT,
  PRIMARY KEY (quote_id, position)
);
`,
  },
];
