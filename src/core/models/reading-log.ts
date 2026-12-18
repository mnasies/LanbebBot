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
): Promise<ReadingLog | null> {
  const now = new Date().toISOString();
  const cleanNote = input.note?.trim() || null;

  const saved = await db.get<ReadingLog>(
    `INSERT INTO reading_logs (
      membership_id, commitment_id, log_date, pages_read, note, created_at, updated_at
    ) SELECT ?, ?, ?, ?, ?, ?, ?
    WHERE EXISTS (
      SELECT 1 FROM memberships m JOIN challenges c ON c.id = m.challenge_id
      JOIN commitments b ON b.membership_id = m.id
      LEFT JOIN library_book_progress p ON p.id = b.library_book_id
      LEFT JOIN reading_logs prior ON prior.commitment_id = b.id AND prior.log_date = ?
      WHERE m.id = ? AND b.id = ? AND m.status = 'approved'
        AND ((c.status = 'active' AND c.archived_on IS NULL) OR EXISTS (
          SELECT 1 FROM reading_day_policy policy WHERE policy.challenge_id = c.id
        ))
        AND c.start_date <= ? AND (c.end_date IS NULL OR c.end_date >= ?)
        AND NOT EXISTS (
          SELECT 1 FROM reading_day_policy p WHERE p.challenge_id = c.id
            AND (p.next_date > ? OR ? < date(b.created_at, '+3 hours')
              OR ? < date(?, '-' || c.grace_period_days || ' days', '+3 hours'))
        )
        AND (b.effective_on IS NULL OR (b.effective_on <= ? AND date(COALESCE(m.joined_at, m.created_at), '+3 hours') <= ?))
        AND (b.retired_on IS NULL OR b.retired_on > ?)
        AND ((c.penalty_birr > 0 AND NOT EXISTS (
          SELECT 1 FROM reading_day_policy policy WHERE policy.challenge_id = c.id AND policy.first_date <= ?
        )) OR p.id IS NULL OR ? <= MAX(
          COALESCE(prior.pages_read, 0), p.total_pages - p.position + COALESCE(prior.pages_read, 0)
        ))
        AND COALESCE((
          SELECT action FROM challenge_lifecycle
          WHERE challenge_id = c.id AND effective_date <= ? AND action IN ('pause', 'resume')
          ORDER BY effective_date DESC, id DESC LIMIT 1
        ), 'resume') <> 'pause'
    )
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
      input.logDate,
      input.membershipId,
      input.commitmentId,
      input.logDate,
      input.logDate,
      input.logDate,
      input.logDate,
      input.logDate,
      now,
      input.logDate,
      input.logDate,
      input.logDate,
      input.logDate,
      input.pagesRead,
      input.logDate,
      input.preserveNote ? 1 : 0,
    ]
  );

  return saved;
}
