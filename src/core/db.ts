// SQLite connection singleton and schema initialization.
import Database from 'better-sqlite3';

let dbInstance: Database.Database | null = null;

export function getDb(dbPath = 'lanbeb.db'): Database.Database {
  if (dbInstance) {
    return dbInstance;
  }

  dbInstance = new Database(dbPath);
  dbInstance.pragma('journal_mode = WAL');
  dbInstance.pragma('foreign_keys = ON');

  initSchema(dbInstance);

  return dbInstance;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export function initSchema(db: Database.Database): void {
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

    CREATE INDEX IF NOT EXISTS idx_memberships_challenge ON memberships(challenge_id);
    CREATE INDEX IF NOT EXISTS idx_memberships_user ON memberships(user_id);
    CREATE INDEX IF NOT EXISTS idx_reading_logs_membership_date ON reading_logs(membership_id, log_date);
    CREATE INDEX IF NOT EXISTS idx_invite_links_token ON invite_links(token);
  `);
}
