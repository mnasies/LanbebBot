// Data access: user queries (findByTelegramId, findById, createOrUpdate).
import type { DbClient } from '../db';
import type { User } from '../types';

export function formatUserLabel(user: User | null): string {
  if (!user) return 'Unknown';
  return user.display_name || [user.first_name, user.last_name].filter(Boolean).join(' ');
}

export async function findByTelegramId(
  db: DbClient,
  telegramId: number
): Promise<User | null> {
  return db.get<User>('SELECT * FROM users WHERE telegram_id = ?', [telegramId]);
}

export async function findById(db: DbClient, id: number): Promise<User | null> {
  return db.get<User>('SELECT u.*, p.display_name FROM users u LEFT JOIN reader_preferences p ON p.user_id=u.id WHERE u.id=?', [id]);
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
  const user = await db.get<User>(
    `INSERT INTO users (telegram_id, first_name, last_name, username, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(telegram_id) DO UPDATE SET
       first_name = excluded.first_name,
       last_name = excluded.last_name,
       username = excluded.username
     RETURNING id, telegram_id, first_name, last_name, username, created_at`,
    [
      data.telegram_id,
      data.first_name,
      data.last_name || null,
      data.username || null,
      now,
    ]
  );
  if (!user) throw new Error('User registration returned no record.');
  return user;
}
