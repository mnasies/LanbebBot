// Data access: reading log queries (upsert, get by membership/date).
import type { DbClient } from '../db';
import type { ReadingLog } from '../types';

export interface UpsertReadingLogInput {
  membershipId: number;
  commitmentId: number;
  logDate: string; // YYYY-MM-DD in EAT
  pagesRead: number;
  note?: string | null;
  preserveNote?: boolean;
}

export async function getByKey(
  db: DbClient,
  membershipId: number,
  commitmentId: number,
  logDate: string
): Promise<ReadingLog | null> {
  return db.get<ReadingLog>(
    `SELECT * FROM reading_logs
     WHERE membership_id = ? AND commitment_id = ? AND log_date = ?`,
    [membershipId, commitmentId, logDate]
  );
}

export async function getByMembershipAndDate(
  db: DbClient,
  membershipId: number,
  logDate: string
): Promise<ReadingLog[]> {
  return db.all<ReadingLog>(
    `SELECT * FROM reading_logs
     WHERE membership_id = ? AND log_date = ?
     ORDER BY id ASC`,
    [membershipId, logDate]
  );
}

export async function listByMembership(
  db: DbClient,
  membershipId: number,
  limit = 30
): Promise<ReadingLog[]> {
  return db.all<ReadingLog>(
    `SELECT * FROM reading_logs
     WHERE membership_id = ?
     ORDER BY log_date DESC, id DESC
     LIMIT ?`,
    [membershipId, limit]
  );
}

export async function sumPagesByCommitment(
  db: DbClient,
  commitmentId: number
): Promise<number> {
  const row = await db.get<{ total: number }>(
    `SELECT COALESCE(SUM(pages_read), 0) AS total
     FROM reading_logs
     WHERE commitment_id = ?`,
    [commitmentId]
  );
  return Number(row?.total ?? 0);
}

export async function upsert(
  db: DbClient,
  input: UpsertReadingLogInput
): Promise<ReadingLog> {
  const now = new Date().toISOString();
  const cleanNote = input.note?.trim() || null;

  const saved = await db.get<ReadingLog>(
    `INSERT INTO reading_logs (
      membership_id, commitment_id, log_date, pages_read, note, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(membership_id, commitment_id, log_date)
    DO UPDATE SET
      pages_read = excluded.pages_read,
      note = CASE WHEN ? THEN reading_logs.note ELSE excluded.note END,
      updated_at = excluded.updated_at
    RETURNING *`,
    [
      input.membershipId,
      input.commitmentId,
      input.logDate,
      input.pagesRead,
      cleanNote,
      now,
      now,
      input.preserveNote ? 1 : 0,
    ]
  );

  if (!saved) {
    throw new Error('Failed to retrieve reading log after upsert.');
  }
  return saved;
}
