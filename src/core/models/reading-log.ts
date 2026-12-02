// Data access: reading log queries (upsert, get by membership/date).
import { getDb } from '../db';
import type { ReadingLog } from '../types';

export interface UpsertReadingLogInput {
  membershipId: number;
  commitmentId: number;
  logDate: string; // YYYY-MM-DD in EAT
  pagesRead: number;
  note?: string | null;
}

export function getByKey(
  membershipId: number,
  commitmentId: number,
  logDate: string
): ReadingLog | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT * FROM reading_logs
       WHERE membership_id = ? AND commitment_id = ? AND log_date = ?`
    )
    .get(membershipId, commitmentId, logDate) as ReadingLog | undefined;
  return row ?? null;
}

export function getByMembershipAndDate(
  membershipId: number,
  logDate: string
): ReadingLog[] {
  const db = getDb();
  return db
    .prepare(
      `SELECT * FROM reading_logs
       WHERE membership_id = ? AND log_date = ?
       ORDER BY id ASC`
    )
    .all(membershipId, logDate) as ReadingLog[];
}

export function listByMembership(membershipId: number, limit = 30): ReadingLog[] {
  const db = getDb();
  return db
    .prepare(
      `SELECT * FROM reading_logs
       WHERE membership_id = ?
       ORDER BY log_date DESC, id DESC
       LIMIT ?`
    )
    .all(membershipId, limit) as ReadingLog[];
}

export function sumPagesByCommitment(commitmentId: number): number {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(pages_read), 0) AS total
       FROM reading_logs
       WHERE commitment_id = ?`
    )
    .get(commitmentId) as { total: number };
  return row.total;
}

export function upsert(input: UpsertReadingLogInput): ReadingLog {
  const db = getDb();
  const now = new Date().toISOString();
  const cleanNote = input.note?.trim() || null;

  db.prepare(
    `INSERT INTO reading_logs (
      membership_id, commitment_id, log_date, pages_read, note, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(membership_id, commitment_id, log_date)
    DO UPDATE SET
      pages_read = excluded.pages_read,
      note = excluded.note,
      updated_at = excluded.updated_at`
  ).run(
    input.membershipId,
    input.commitmentId,
    input.logDate,
    input.pagesRead,
    cleanNote,
    now,
    now
  );

  const saved = getByKey(input.membershipId, input.commitmentId, input.logDate);
  if (!saved) {
    throw new Error('Failed to retrieve reading log after upsert.');
  }
  return saved;
}
