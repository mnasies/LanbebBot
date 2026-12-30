import { isValidDateString, todayEAT } from '../date';
import type { DbClient } from '../db';

export interface LibraryBook {
  archived: number;
  id: number;
  title: string;
  author: string | null;
  total_pages: number;
  starting_page: number;
  position: number;
}

type LibraryEntry = { pages_read: number; note: string | null };

export class LibraryError extends Error {
  constructor(readonly code: 'not_found' | 'invalid_field', message: string) {
    super(message);
  }
}

export function listLibrary(db: DbClient, userId: number, archived = false) {
  return db.all<LibraryBook>(
    'SELECT * FROM library_book_progress WHERE user_id = ? AND archived = ? ORDER BY created_at DESC, id DESC',
    [userId, Number(archived)],
  );
}

export async function getLibraryBook(db: DbClient, userId: number, bookId: number, includeArchived = false) {
  const book = await db.get<LibraryBook>('SELECT * FROM library_book_progress WHERE id = ? AND user_id = ?', [bookId, userId]);
  if (!book || (book.archived && !includeArchived)) throw new LibraryError('not_found', 'Book not found.');
  return book;
}

export async function addLibraryBook(db: DbClient, userId: number, input: {
  title: string; author: string | null; totalPages: number; startingPage: number;
}) {
  if (!input.title || input.title.length > 150 || (input.author?.length ?? 0) > 100
    || !Number.isInteger(input.totalPages) || input.totalPages < 1 || input.totalPages > 50_000
    || !Number.isInteger(input.startingPage) || input.startingPage < 0 || input.startingPage >= input.totalPages) {
    throw new LibraryError('invalid_field', 'Enter a valid book title, page count and last page finished.');
  }
  const result = await db.run(
    `INSERT INTO library_books(user_id, title, author, total_pages, starting_page, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    [userId, input.title, input.author, input.totalPages, input.startingPage, new Date().toISOString()],
  );
  if (result.lastRowId === null) throw new Error('Library book was not created.');
  return getLibraryBook(db, userId, result.lastRowId);
}

export async function readBookHistory(db: DbClient, userId: number, bookId: number) {
  const book = await getLibraryBook(db, userId, bookId, true);
  const history = await db.all<LibraryEntry & { date: string; challengeName: string | null }>(
    `SELECT l.log_date AS date, l.pages_read, l.note, NULL AS challengeName FROM personal_reading_logs l WHERE l.book_id = ?
    UNION ALL
    SELECT l.log_date, l.pages_read, l.note, c.name FROM reading_logs l
    JOIN commitments b ON b.id = l.commitment_id JOIN memberships m ON m.id = b.membership_id
    JOIN challenges c ON c.id = m.challenge_id WHERE b.library_book_id = ? AND m.user_id = ?
    ORDER BY date DESC LIMIT 30`, [bookId, bookId, userId],
  );
  return { book, history };
}

export type HistoryFilters = {
  bookId?: number;
  challenge?: number | 'personal';
  from?: string;
  to?: string;
  before?: { date: string; source: number; id: number };
};

type HistoryRow = LibraryEntry & {
  id: number;
  source: number;
  date: string;
  book_id: number;
  title: string;
  challenge_id: number | null;
  challenge_name: string | null;
  archived_on: string | null;
};

export async function readLibraryHistory(db: DbClient, userId: number, filters: HistoryFilters) {
  const pageSize = 20;
  const bookId = filters.bookId ?? null;
  const from = filters.from ?? '0100-01-01';
  const to = filters.to ?? '9999-12-31';
  const challenge = filters.challenge ?? null;
  const cursor = filters.before;
  const rows = await db.all<HistoryRow>(
    `WITH entries AS (
       SELECT l.id, 0 AS source, l.log_date AS date, b.id AS book_id, b.title,
         l.pages_read, l.note, NULL AS challenge_id, NULL AS challenge_name, NULL AS archived_on
       FROM library_books b JOIN personal_reading_logs l ON l.book_id = b.id
       WHERE b.user_id = ? AND (? IS NULL OR b.id = ?) AND l.log_date BETWEEN ? AND ?
         AND (? IS NULL OR ? = 'personal')
       UNION ALL
       SELECT l.id, 1, l.log_date, b.id, b.title, l.pages_read, l.note, c.id, c.name, c.archived_on
       FROM memberships m JOIN challenges c ON c.id = m.challenge_id
       JOIN reading_logs l ON l.membership_id = m.id
       JOIN commitments k ON k.id = l.commitment_id AND k.membership_id = m.id
       JOIN library_books b ON b.id = k.library_book_id AND b.user_id = m.user_id
       WHERE m.user_id = ? AND (? IS NULL OR b.id = ?) AND l.log_date BETWEEN ? AND ?
         AND (? IS NULL OR c.id = ?)
     )
     SELECT * FROM entries WHERE (? IS NULL OR (date, source, id) < (?, ?, ?))
     ORDER BY date DESC, source DESC, id DESC LIMIT ?`,
    [userId, bookId, bookId, from, to, challenge, challenge,
      userId, bookId, bookId, from, to, challenge, challenge,
      cursor?.date ?? null, cursor?.date ?? null, cursor?.source ?? null, cursor?.id ?? null, pageSize + 1],
  );
  const items = rows.slice(0, pageSize);
  const last = items.at(-1);
  return {
    entries: items.map((row) => ({
      date: row.date, bookId: row.book_id, title: row.title, pagesRead: row.pages_read, note: row.note,
      challengeId: row.challenge_id, challengeName: row.challenge_name, archivedOn: row.archived_on,
    })),
    next: rows.length > pageSize && last ? `${last.date}:${last.source}:${last.id}` : null,
  };
}

export function listReadingHistoryChallenges(db: DbClient, userId: number) {
  return db.all<{ id: number; name: string; archivedOn: string | null }>(
    `SELECT c.id, c.name, c.archived_on AS archivedOn
     FROM memberships m JOIN challenges c ON c.id = m.challenge_id
     WHERE m.user_id = ? AND EXISTS (SELECT 1 FROM reading_logs l WHERE l.membership_id = m.id)
     ORDER BY c.name COLLATE NOCASE, c.id`, [userId],
  );
}

function checkDate(date: string) {
  if (!isValidDateString(date) || date > todayEAT()) {
    throw new LibraryError('invalid_field', 'Choose a valid date on or before today in EAT.');
  }
}

export async function readPersonalEntry(db: DbClient, userId: number, bookId: number, date: string) {
  const book = await getLibraryBook(db, userId, bookId);
  checkDate(date);
  const entry = await db.get<LibraryEntry>(
    'SELECT pages_read, note FROM personal_reading_logs WHERE book_id = ? AND log_date = ?', [bookId, date],
  );
  // Preserve the ability to correct entries for old commitments that already exceed their page count.
  const maxPages = Math.max(entry?.pages_read ?? 0, book.total_pages - book.position + (entry?.pages_read ?? 0));
  return { book, entry, maxPages };
}

export async function writePersonalEntry(
  db: DbClient, userId: number, bookId: number, date: string, pages: number, note?: string | null,
) {
  await getLibraryBook(db, userId, bookId);
  checkDate(date);
  if (!Number.isInteger(pages) || pages < 0 || pages > 50_000 || (note?.length ?? 0) > 300) {
    throw new LibraryError('invalid_field', 'Enter a whole number of pages and a note of up to 300 characters.');
  }
  const saved = await db.get<LibraryEntry>(
    `INSERT INTO personal_reading_logs(book_id, log_date, pages_read, note)
     SELECT b.id, ?, ?, ? FROM library_book_progress b
     LEFT JOIN personal_reading_logs prior ON prior.book_id = b.id AND prior.log_date = ?
     WHERE b.id = ? AND b.user_id = ? AND b.archived=0
       AND ? <= MAX(COALESCE(prior.pages_read, 0), b.total_pages - b.position + COALESCE(prior.pages_read, 0))
     ON CONFLICT(book_id, log_date) DO UPDATE SET
       pages_read = excluded.pages_read, note = CASE WHEN ? THEN personal_reading_logs.note ELSE excluded.note END
     RETURNING pages_read, note`,
    [date, pages, note ?? null, date, bookId, userId, pages, Number(note === undefined)],
  );
  if (!saved) throw new LibraryError('invalid_field', 'The entry exceeds the remaining pages. Check the edition length or correct an earlier log.');
  return { entry: saved, book: await getLibraryBook(db, userId, bookId) };
}

// Compare the same ordered snapshot inside the write so a new link or a change
// to the last remaining book requires a fresh confirmation.
const linkSnapshot = `SELECT json_group_array(json_object(
    'id', k.id, 'name', c.name, 'pending', m.status='pending',
    'last', NOT EXISTS (SELECT 1 FROM commitments other WHERE other.membership_id=m.id
      AND other.library_book_id IS NOT k.library_book_id AND other.retired_on IS NULL)
  ) ORDER BY k.id)
  FROM commitments k JOIN memberships m ON m.id=k.membership_id
  JOIN challenges c ON c.id=m.challenge_id
  WHERE k.library_book_id=? AND m.user_id=? AND m.status IN ('approved','pending')
    AND k.retired_on IS NULL AND c.status!='ended' AND c.archived_on IS NULL
    AND (c.end_date IS NULL OR c.end_date>=?)`;

export async function bookLinks(db: DbClient, userId: number, bookId: number) {
  const row = await db.get<{revision:string}>(`SELECT (${linkSnapshot}) revision`, [bookId,userId,todayEAT()]);
  const revision = row!.revision;
  return { revision, links: JSON.parse(revision) };
}

export async function manageBook(db: DbClient, userId: number, bookId: number, action: unknown, revision: unknown) {
  await getLibraryBook(db, userId, bookId, true);
  if (typeof revision !== 'string' || (action !== 'delete' && action !== 'archive' && action !== 'restore')) {
    throw new LibraryError('invalid_field','Review this book before changing it.');
  }
  const mutation = action === 'delete' ? 'DELETE FROM library_books'
    : 'UPDATE library_books SET archived=' + Number(action === 'archive');
  const result = await db.run(`${mutation} WHERE id=? AND user_id=? AND (${linkSnapshot})=?`,
    [bookId,userId,bookId,userId,todayEAT(),revision]);
  if (!result.changes) throw new LibraryError('invalid_field','Challenge links changed. Reopen the book and review them.');
}
