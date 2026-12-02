// Data access: user queries (findByTelegramId, createOrUpdate).
import { getDb } from '../db';
import type { User } from '../types';

export function findByTelegramId(telegramId: number): User | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM users WHERE telegram_id = ?').get(telegramId) as User | undefined;
  return row || null;
}

export function findById(id: number): User | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as User | undefined;
  return row || null;
}

export function createOrUpdate(data: {
  telegram_id: number;
  first_name: string;
  last_name?: string | null;
  username?: string | null;
}): User {
  const db = getDb();
  const now = new Date().toISOString();

  const existing = findByTelegramId(data.telegram_id);
  if (existing) {
    db.prepare(`
      UPDATE users
      SET first_name = ?, last_name = ?, username = ?
      WHERE id = ?
    `).run(data.first_name, data.last_name || null, data.username || null, existing.id);

    return {
      ...existing,
      first_name: data.first_name,
      last_name: data.last_name || null,
      username: data.username || null,
    };
  }

  const result = db.prepare(`
    INSERT INTO users (telegram_id, first_name, last_name, username, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(data.telegram_id, data.first_name, data.last_name || null, data.username || null, now);

  return {
    id: Number(result.lastInsertRowid),
    telegram_id: data.telegram_id,
    first_name: data.first_name,
    last_name: data.last_name || null,
    username: data.username || null,
    created_at: now,
  };
}
