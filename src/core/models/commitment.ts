// Data access: commitment queries (create, list by membership).
import type { DbClient, DbStatementSpec } from '../db';
import type { Commitment } from '../types';
import { todayEAT } from '../date';

export interface CommitmentInput {
  bookTitle: string;
  bookAuthor?: string | null;
  totalPages: number;
  pagesPerDay: number;
  targetEndDate?: string | null;
}

export async function listByMembership(
  db: DbClient,
  membershipId: number
): Promise<Commitment[]> {
  return db.all<Commitment>(
    'SELECT * FROM commitments WHERE membership_id = ? ORDER BY id ASC',
    [membershipId]
  );
}

export function insertCommitments(
  items: CommitmentInput[],
  memberCondition: string,
  memberParams: unknown[]
): DbStatementSpec {
  const now = new Date().toISOString();
  const books = items.map((item) => [
    item.bookTitle.trim(), item.bookAuthor?.trim() || null, item.totalPages,
    item.pagesPerDay, item.targetEndDate ?? null,
  ]);
  return {
    sql: `INSERT INTO commitments (
      membership_id, book_title, book_author, total_pages, pages_per_day, target_end_date, created_at
    ) SELECT m.id, json_extract(book.value, '$[0]'), json_extract(book.value, '$[1]'),
      json_extract(book.value, '$[2]'), json_extract(book.value, '$[3]'), json_extract(book.value, '$[4]'), ?
      FROM memberships m CROSS JOIN json_each(?) AS book
      WHERE ${memberCondition} ORDER BY book.key`,
    params: [now, JSON.stringify(books), ...memberParams],
  };
}

export async function insertInitialCommitments(
  db: DbClient,
  membershipId: number,
  items: CommitmentInput[]
): Promise<Commitment[] | null> {
  if (items.length === 0) return null;
  const insert = insertCommitments(
    items,
    `m.id = ? AND m.status = 'approved' AND NOT EXISTS (SELECT 1 FROM commitments WHERE membership_id = m.id)
      AND EXISTS (SELECT 1 FROM challenges c WHERE c.id = m.challenge_id AND c.status = 'active'
        AND c.archived_on IS NULL AND (c.end_date IS NULL OR c.end_date >= ?))`,
    [membershipId, todayEAT()]
  );
  const result = await db.run(insert.sql, insert.params);
  return result.changes === items.length ? listByMembership(db, membershipId) : null;
}
