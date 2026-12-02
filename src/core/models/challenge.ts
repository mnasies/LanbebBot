// Data access: challenge queries (listPublic, getById).
import { getDb } from '../db';
import type { Challenge } from '../types';

export function getById(id: number): Challenge | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM challenges WHERE id = ?')
    .get(id) as Challenge | undefined;
  return row ?? null;
}

export function listPublic(limit = 5, offset = 0): Challenge[] {
  const db = getDb();
  return db
    .prepare(
      `SELECT * FROM challenges
       WHERE visibility = 'public' AND status = 'active'
       ORDER BY created_at DESC, id DESC
       LIMIT ? OFFSET ?`
    )
    .all(limit, offset) as Challenge[];
}

export function countPublic(): number {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT COUNT(*) AS count FROM challenges
       WHERE visibility = 'public' AND status = 'active'`
    )
    .get() as { count: number };
  return row.count;
}
