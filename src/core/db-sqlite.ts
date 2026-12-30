// Node-only better-sqlite3 adapter implementing DbClient for local polling & tests.
// Never import this file from Cloudflare Worker entrypoints.
import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import type { DbClient, DbRunResult, DbStatementSpec } from './db';

export interface SqliteDbHandle {
  client: DbClient;
  raw: Database.Database;
  close(): void;
}

export function initSqliteSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      telegram_id INTEGER UNIQUE NOT NULL,
      first_name TEXT NOT NULL,
      last_name TEXT,
      username TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS challenges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL REFERENCES users(id),
      name TEXT NOT NULL,
      description TEXT,
      penalty_birr INTEGER NOT NULL CHECK (penalty_birr > 0),
      start_date TEXT NOT NULL,
      end_date TEXT,
      grace_period_days INTEGER NOT NULL DEFAULT 0 CHECK (grace_period_days >= 0),
      visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('public', 'private')),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'ended')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS challenge_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
      rule_type TEXT NOT NULL,
      params TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS memberships (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'left')),
      joined_at TEXT,
      created_at TEXT NOT NULL,
      UNIQUE(challenge_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS commitments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE CASCADE,
      book_title TEXT NOT NULL,
      book_author TEXT,
      total_pages INTEGER NOT NULL CHECK (total_pages > 0),
      pages_per_day INTEGER NOT NULL CHECK (pages_per_day > 0),
      target_end_date TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reading_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE CASCADE,
      commitment_id INTEGER NOT NULL REFERENCES commitments(id) ON DELETE CASCADE,
      log_date TEXT NOT NULL,
      pages_read INTEGER NOT NULL CHECK (pages_read >= 0),
      note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(membership_id, commitment_id, log_date)
    );

    CREATE TABLE IF NOT EXISTS invite_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
      token TEXT UNIQUE NOT NULL,
      created_by INTEGER NOT NULL REFERENCES users(id),
      expires_at TEXT,
      max_uses INTEGER,
      use_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_memberships_challenge ON memberships(challenge_id);
    CREATE INDEX IF NOT EXISTS idx_memberships_user ON memberships(user_id);
    CREATE INDEX IF NOT EXISTS idx_reading_logs_membership_date ON reading_logs(membership_id, log_date);
    CREATE INDEX IF NOT EXISTS idx_invite_links_token ON invite_links(token);
  `);
  db.transaction(() => {
    const columns = db.pragma('table_info(challenges)') as Array<{ name: string }>;
    if (!columns.some(({ name }) => name === 'manage_version')) {
      db.exec(readFileSync(new URL('../../migrations/0002_challenge_management.sql', import.meta.url), 'utf8'));
    }
    const books = db.pragma('table_info(commitments)') as Array<{ name: string }>;
    if (!books.some(({ name }) => name === 'library_book_id')) {
      db.exec(readFileSync(new URL('../../migrations/0003_reading_library.sql', import.meta.url), 'utf8'));
    }
    const readingDays = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'reading_day_policy'").get();
    if (!readingDays) {
      db.exec(readFileSync(new URL('../../migrations/0004_finalized_reading_days.sql', import.meta.url), 'utf8'));
    }
    const notices = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'mini_app_notices'").get();
    if (!notices) {
      db.exec(readFileSync(new URL('../../migrations/0005_mini_app_notices.sql', import.meta.url), 'utf8'));
    }
    const periods = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'membership_periods'").get();
    if (!periods) {
      db.exec(readFileSync(new URL('../../migrations/0006_participation_and_invites.sql', import.meta.url), 'utf8'));
    }
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'reader_preferences'").get()) {
      db.exec(readFileSync(new URL('../../migrations/0007_reader_preferences.sql', import.meta.url), 'utf8'));
    }
    if (!db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name='avatar'").get()) {
      db.exec(readFileSync(new URL("../../migrations/0008_social.sql", import.meta.url), "utf8"));
    }
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='group_reports'").get()) {
      db.exec(readFileSync(new URL("../../migrations/0009_group_reports.sql", import.meta.url), "utf8"));
    }
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='detach_library_book'").get()) {
      db.exec(readFileSync(new URL('../../migrations/0010_book_management.sql', import.meta.url), 'utf8'));
    }
  }).immediate();
}

export function createSqliteDb(dbPath = 'lanbeb.db'): SqliteDbHandle {
  const raw = new Database(dbPath);
  raw.pragma('journal_mode = WAL');
  raw.pragma('foreign_keys = ON');
  initSqliteSchema(raw);

  const runSync = (sql: string, params: unknown[] = []): DbRunResult => {
    const info = raw.prepare(sql).run(...params);
    return {
      lastRowId: info.lastInsertRowid !== undefined ? Number(info.lastInsertRowid) : null,
      changes: info.changes,
    };
  };

  const client: DbClient = {
    async get<T = Record<string, unknown>>(
      sql: string,
      params: unknown[] = []
    ): Promise<T | null> {
      const row = raw.prepare(sql).get(...params) as T | undefined;
      return row ?? null;
    },

    async all<T = Record<string, unknown>>(
      sql: string,
      params: unknown[] = []
    ): Promise<T[]> {
      return raw.prepare(sql).all(...params) as T[];
    },

    async run(sql: string, params: unknown[] = []): Promise<DbRunResult> {
      return runSync(sql, params);
    },

    async batch(statements: DbStatementSpec[]): Promise<DbRunResult[]> {
      if (statements.length === 0) return [];
      const tx = raw.transaction((stmts: DbStatementSpec[]): DbRunResult[] =>
        stmts.map((s) => runSync(s.sql, s.params ?? []))
      );
      return tx(statements);
    },
  };

  return {
    client,
    raw,
    close(): void {
      raw.close();
    },
  };
}
