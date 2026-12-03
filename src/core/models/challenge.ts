// Data access: challenge queries (listPublic, countPublic, getById).
import type { DbClient } from '../db';
import type { Challenge } from '../types';

export async function getById(db: DbClient, id: number): Promise<Challenge | null> {
  return db.get<Challenge>('SELECT * FROM challenges WHERE id = ?', [id]);
}

export async function listPublic(
  db: DbClient,
  limit = 5,
  offset = 0
): Promise<Challenge[]> {
  return db.all<Challenge>(
    `SELECT * FROM challenges
     WHERE visibility = 'public' AND status = 'active'
     ORDER BY created_at DESC, id DESC
     LIMIT ? OFFSET ?`,
    [limit, offset]
  );
}

export async function countPublic(db: DbClient): Promise<number> {
  const row = await db.get<{ count: number }>(
    `SELECT COUNT(*) AS count FROM challenges
     WHERE visibility = 'public' AND status = 'active'`
  );
  return Number(row?.count ?? 0);
}
