import type { DbClient } from '../db';
import type { Commitment } from '../types';

export function commitmentApplies(book: Commitment, date: string): boolean {
  return (book.effective_on === null || book.effective_on <= date)
    && (book.retired_on === null || book.retired_on > date);
}

export function commitmentTarget(book: Commitment, earlierPages: number, date: string, penaltyBirr: number): number {
  if (!commitmentApplies(book, date)) return 0;
  if (penaltyBirr > 0) return book.pages_per_day;
  return Math.min(book.pages_per_day, Math.max(0, book.total_pages - book.starting_page - earlierPages));
}

export async function dailyReadingTarget(db: DbClient, membershipId: number, books: Commitment[], date: string, penaltyBirr: number) {
  const earlier = penaltyBirr > 0 ? [] : await db.all<{ commitment_id: number; total: number }>(
    `SELECT commitment_id, SUM(pages_read) AS total FROM reading_logs
     WHERE membership_id = ? AND log_date < ? GROUP BY commitment_id`, [membershipId, date],
  );
  const pages = new Map(earlier.map((item) => [item.commitment_id, item.total]));
  return books.reduce((sum, book) => sum + commitmentTarget(book, pages.get(book.id) ?? 0, date, penaltyBirr), 0);
}
