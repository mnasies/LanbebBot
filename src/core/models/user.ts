// Data access: user queries (findByTelegramId, findById, createOrUpdate).
import type { DbClient } from '../db';
import type { User } from '../types';

export async function findByTelegramId(
  db: DbClient,
  telegramId: number
): Promise<User | null> {
  return db.get<User>('SELECT * FROM users WHERE telegram_id = ?', [telegramId]);
}

export async function findById(db: DbClient, id: number): Promise<User | null> {
  return db.get<User>('SELECT * FROM users WHERE id = ?', [id]);
}

export async function createOrUpdate(
  db: DbClient,
  data: {
    telegram_id: number;
    first_name: string;
    last_name?: string | null;
    username?: string | null;
  }
): Promise<User> {
  const now = new Date().toISOString();
  const existing = await findByTelegramId(db, data.telegram_id);

  if (existing) {
    await db.run(
      `UPDATE users
       SET first_name = ?, last_name = ?, username = ?
       WHERE id = ?`,
      [data.first_name, data.last_name || null, data.username || null, existing.id]
    );

    return {
      ...existing,
      first_name: data.first_name,
      last_name: data.last_name || null,
      username: data.username || null,
    };
  }

  const result = await db.run(
    `INSERT INTO users (telegram_id, first_name, last_name, username, created_at)
     VALUES (?, ?, ?, ?, ?)`,
    [
      data.telegram_id,
      data.first_name,
      data.last_name || null,
      data.username || null,
      now,
    ]
  );

  return {
    id: Number(result.lastRowId),
    telegram_id: data.telegram_id,
    first_name: data.first_name,
    last_name: data.last_name || null,
    username: data.username || null,
    created_at: now,
  };
}
