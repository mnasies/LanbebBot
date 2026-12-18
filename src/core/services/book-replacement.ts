import { addDays } from '../date';
import type { DbClient } from '../db';
import { insertCommitments, type CommitmentInput } from '../models/commitment';
import { getChallengeRules } from './challenge';
import { validateCommitments } from './commitment';
import { getReadingOptions, ReadingLogError } from './reading-log';
import { commitmentApplies } from './reading-target';
import { getReadingDayPolicy } from './reading-days';

export async function replaceChallengeBook(
  db: DbClient, userId: number, challengeId: number, commitmentId: number, replacement: CommitmentInput,
) {
  const { challenge, membership, commitments, today } = await getReadingOptions(db, challengeId, userId);
  const date = addDays(today, 1);
  const policy = await getReadingDayPolicy(db, challengeId);
  if ((challenge.penalty_birr !== 0 && (!policy || date < policy.firstDate)) || (challenge.end_date && challenge.end_date < date)) {
    throw new ReadingLogError('closed', 'This challenge cannot switch books under its current settings.');
  }
  const current = commitments.find((book) => book.id === commitmentId);
  if (!current) throw new ReadingLogError('not_found', 'Book commitment not found.');
  if (!commitmentApplies(current, today) || current.retired_on !== null) {
    throw new ReadingLogError('closed', 'This book has already been switched or has not started yet.');
  }
  const others = commitments.filter((book) => book.id !== commitmentId && commitmentApplies(book, date));
  if (replacement.libraryBookId != null
    && (replacement.libraryBookId === current.library_book_id || others.some((book) => book.library_book_id === replacement.libraryBookId))) {
    throw new ReadingLogError('invalid_field', 'Choose a different book for the replacement.');
  }

  const validation = validateCommitments(await getChallengeRules(db, challengeId), [replacement, ...others.map((book) => ({
    bookTitle: book.book_title, totalPages: book.total_pages, pagesPerDay: book.pages_per_day,
  }))]);
  if (!validation.valid) throw new ReadingLogError('invalid_field', validation.reasons.join(' '));

  const maxId = commitments.reduce((max, book) => Math.max(max, book.id), 0);
  const [retired] = await db.batch([
    {
      sql: `UPDATE commitments SET retired_on = ?
        WHERE id = ? AND membership_id = ? AND retired_on IS NULL
          AND (SELECT MAX(id) FROM commitments WHERE membership_id = ?) = ?
          AND EXISTS (SELECT 1 FROM memberships m JOIN challenges c ON c.id = m.challenge_id
            WHERE m.id = ? AND m.status = 'approved' AND c.status = 'active' AND c.archived_on IS NULL
            AND (c.penalty_birr = 0 OR EXISTS (
              SELECT 1 FROM reading_day_policy p WHERE p.challenge_id = c.id AND p.first_date <= ?
            )) AND (c.end_date IS NULL OR c.end_date >= ?))`,
      params: [date, commitmentId, membership.id, membership.id, maxId, membership.id, date, date],
    },
    insertCommitments([{ ...replacement, effectiveOn: date }], 'm.id = ? AND changes() = 1', [membership.id]),
  ]);
  if (retired?.changes !== 1) throw new ReadingLogError('closed', 'The challenge or its books changed. Reload and try again.');
  return { effectiveOn: date };
}
