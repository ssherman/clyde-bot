import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openDatabase } from './database.js';
import { migrations } from './migrations.js';

describe('openDatabase', () => {
  it('creates the schema', () => {
    const db = openDatabase(':memory:');
    const names = (
      db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]
    ).map((r) => r.name);
    expect(names).toEqual(
      expect.arrayContaining(['guild_counters', 'quotes', 'quote_attachments']),
    );
    db.close();
  });

  it('enforces foreign keys', () => {
    const db = openDatabase(':memory:');
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
    db.close();
  });

  it('is safe to open twice', () => {
    const dir = mkdtempSync(join(tmpdir(), 'clyde-'));
    try {
      const file = join(dir, 'nested', 'bot.db');
      openDatabase(file).close();
      const db = openDatabase(file);
      try {
        expect(db.pragma('user_version', { simple: true })).toBe(migrations.length);
      } finally {
        db.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
