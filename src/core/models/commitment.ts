// Data access: commitment queries (create, list by membership).
import { getDb } from '../db';
import type { Commitment } from '../types';

export interface CommitmentInput {
  bookTitle: string;
  bookAuthor?: string | null;
  totalPages: number;
  pagesPerDay: number;
  targetEndDate?: string | null;
}

export function replaceForMembership(
  membershipId: number,
  items: CommitmentInput[]
): Commitment[] {
  const db = getDb();
  const now = new Date().toISOString();
  const del = db.prepare('DELETE FROM commitments WHERE membership_id = ?');
  const insert = db.prepare(
    `INSERT INTO commitments (
      membership_id, book_title, book_author, total_pages, pages_per_day, target_end_date, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`
  );

  const tx = db.transaction((commitments: CommitmentInput[]): Commitment[] => {
    del.run(membershipId);
    const created: Commitment[] = [];
    for (const item of commitments) {
      const bookTitle = item.bookTitle.trim();
      const bookAuthor = item.bookAuthor?.trim() || null;
      const targetEndDate = item.targetEndDate ?? null;
      const result = insert.run(
        membershipId,
        bookTitle,
        bookAuthor,
        item.totalPages,
        item.pagesPerDay,
        targetEndDate,
        now
      );
      created.push({
        id: Number(result.lastInsertRowid),
        membership_id: membershipId,
        book_title: bookTitle,
        book_author: bookAuthor,
        total_pages: item.totalPages,
        pages_per_day: item.pagesPerDay,
        target_end_date: targetEndDate,
        created_at: now,
      });
    }
    return created;
  });

  return tx(items);
}

export function listByMembership(membershipId: number): Commitment[] {
  const db = getDb();
  return db
    .prepare('SELECT * FROM commitments WHERE membership_id = ? ORDER BY id ASC')
    .all(membershipId) as Commitment[];
}
