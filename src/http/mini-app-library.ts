import { addDays, isValidDateString, todayEAT } from '../core/date';
import type { DbClient } from '../core/db';
import { sanitizeText } from '../core/input';
import {
  bookLinks, manageBook, addLibraryBook, LibraryError, listLibrary, listReadingHistoryChallenges, readBookHistory, readLibraryHistory,
  readPersonalEntry, writePersonalEntry, type HistoryFilters, type LibraryBook,
} from '../core/services/library';

type LibraryRoute =
  | { kind: 'collection'; allow: 'GET, POST' }
  | { kind: 'history'; allow: 'GET' }
  | { kind: 'book'; allow: 'GET, POST'; bookId: number }
  | { kind: 'entry'; allow: 'GET, PUT'; bookId: number; date: string };

export function libraryRoute(path: string): LibraryRoute | null {
  if (path === '/api/me/library') return { kind: 'collection', allow: 'GET, POST' };
  if (path === '/api/me/library/history') return { kind: 'history', allow: 'GET' };
  const [, rawId, date] = /^\/api\/me\/library\/(\d+)(?:\/logs\/([^/]+))?$/.exec(path) ?? [];
  const bookId = Number(rawId);
  if (!Number.isSafeInteger(bookId) || bookId < 1) return null;
  return date === undefined ? { kind: 'book', allow: 'GET, POST', bookId } : { kind: 'entry', allow: 'GET, PUT', bookId, date };
}

export function libraryBook(book: LibraryBook) {
  return {
    ...(book.archived ? { archived: true } : {}),
    id: book.id, title: book.title, author: book.author, totalPages: book.total_pages,
    position: Math.min(book.position, book.total_pages),
  };
}

export async function runLibrary(
  db: DbClient, userId: number, route: LibraryRoute, method: string, body: Record<string, unknown> | null,
  params: URLSearchParams,
) {
  try {
    if (route.kind === 'history') {
      const filters = historyFilters(params);
      const [history, challenges] = await Promise.all([
        readLibraryHistory(db, userId, filters), listReadingHistoryChallenges(db, userId),
      ]);
      return { status: 200, data: { ...history, challenges, today: todayEAT() } };
    }
    if (route.kind === 'collection') {
      if (method === 'GET') return { status: 200, data: { books: (await listLibrary(db, userId, params.get('archived') === '1')).map(libraryBook) } };
      const { title, author, totalPages, startingPage } = body ?? {};
      if (typeof title !== 'string' || (author != null && typeof author !== 'string')
        || typeof totalPages !== 'number' || typeof startingPage !== 'number') {
        throw new LibraryError('invalid_field', 'Enter a title, total pages and last page finished.');
      }
      const book = await addLibraryBook(db, userId, {
        title: sanitizeText(title), author: author ? sanitizeText(author) || null : null, totalPages, startingPage,
      });
      return { status: 201, data: { book: libraryBook(book) } };
    }
    if (route.kind === 'book') {
      if (method === 'POST') {
        await manageBook(db,userId,route.bookId,body?.['action'],body?.['revision']);
        return { status: 200, data: { status: 'saved' } };
      }
      const links = await bookLinks(db,userId,route.bookId);
      const { book, history } = await readBookHistory(db, userId, route.bookId);
      const today = todayEAT();
      return { status: 200, data: { ...links, book: libraryBook(book), dates: [today, addDays(today, -1), addDays(today, -2)], history: history.map((entry) => ({
        date: entry.date, pagesRead: entry.pages_read, note: entry.note, challengeName: entry.challengeName,
      })) } };
    }
    if (method === 'GET') {
      const { book, entry, maxPages } = await readPersonalEntry(db, userId, route.bookId, route.date);
      return { status: 200, data: {
        book: libraryBook(book), maxPages, entry: entry ? { pagesRead: entry.pages_read, note: entry.note } : null,
      } };
    }
    const { pagesRead, note } = body ?? {};
    if (typeof pagesRead !== 'number' || (note != null && typeof note !== 'string')) {
      throw new LibraryError('invalid_field', 'Enter a page count and an optional text note.');
    }
    const saved = await writePersonalEntry(db, userId, route.bookId, route.date, pagesRead,
      note === undefined ? undefined : note ? sanitizeText(note) : null);
    return { status: 200, data: {
      book: libraryBook(saved.book), entry: { pagesRead: saved.entry.pages_read, note: saved.entry.note },
    } };
  } catch (error) {
    if (!(error instanceof LibraryError)) throw error;
    return error.code === 'not_found'
      ? { status: 404, data: { error: error.code } }
      : { status: 400, data: { error: error.code, reasons: [error.message] } };
  }
}

function historyFilters(params: URLSearchParams): HistoryFilters {
  function positiveId(value: string): number {
    const id = Number(value);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(id) || id < 1) {
      throw new LibraryError('invalid_field', 'Select a valid book or challenge.');
    }
    return id;
  }
  const filters: HistoryFilters = {};
  const book = params.get('book');
  const challenge = params.get('challenge');
  const from = params.get('from');
  const to = params.get('to');
  const before = params.get('before');
  if (book !== null) filters.bookId = positiveId(book);
  if (challenge !== null) filters.challenge = challenge === 'personal' ? challenge : positiveId(challenge);
  if ((from !== null && !isValidDateString(from)) || (to !== null && !isValidDateString(to))
    || (from && to && from > to)) {
    throw new LibraryError('invalid_field', 'Choose a valid date range.');
  }
  if (from) filters.from = from;
  if (to) filters.to = to;
  if (before !== null) {
    const [date, source, id, extra] = before.split(':');
    if (!date || !isValidDateString(date) || (source !== '0' && source !== '1') || !id || extra !== undefined) {
      throw new LibraryError('invalid_field', 'Invalid history page.');
    }
    filters.before = { date, source: Number(source), id: positiveId(id) };
  }
  return filters;
}
