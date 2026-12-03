// Data access: commitment queries (create, list by membership).
import type { DbClient, DbStatementSpec } from '../db';
import type { Commitment } from '../types';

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

export async function replaceForMembership(
  db: DbClient,
  membershipId: number,
  items: CommitmentInput[]
): Promise<Commitment[]> {
  const now = new Date().toISOString();
  const statements: DbStatementSpec[] = [
    { sql: 'DELETE FROM commitments WHERE membership_id = ?', params: [membershipId] },
  ];

  for (const item of items) {
    statements.push({
      sql: `INSERT INTO commitments (
        membership_id, book_title, book_author, total_pages, pages_per_day, target_end_date, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      params: [
        membershipId,
        item.bookTitle.trim(),
        item.bookAuthor?.trim() || null,
        item.totalPages,
        item.pagesPerDay,
        item.targetEndDate ?? null,
        now,
      ],
    });
  }

  await db.batch(statements);
  return listByMembership(db, membershipId);
}
