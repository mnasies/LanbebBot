import { addDays, todayEAT } from '../core/date';
import type { DbClient } from '../core/db';
import { sanitizeText } from '../core/input';
import {
  addLibraryBook, LibraryError, listLibrary, readBookHistory, readPersonalEntry, writePersonalEntry, type LibraryBook,
} from '../core/services/library';

type LibraryRoute =
  | { kind: 'collection'; allow: 'GET, POST' }
  | { kind: 'book'; allow: 'GET'; bookId: number }
  | { kind: 'entry'; allow: 'GET, PUT'; bookId: number; date: string };

export function libraryRoute(path: string): LibraryRoute | null {
  if (path === '/api/me/library') return { kind: 'collection', allow: 'GET, POST' };
  const [, rawId, date] = /^\/api\/me\/library\/(\d+)(?:\/logs\/([^/]+))?$/.exec(path) ?? [];
  const bookId = Number(rawId);
  if (!Number.isSafeInteger(bookId) || bookId < 1) return null;
  return date === undefined ? { kind: 'book', allow: 'GET', bookId } : { kind: 'entry', allow: 'GET, PUT', bookId, date };
}

export function libraryBook(book: LibraryBook) {
  return {
    id: book.id, title: book.title, author: book.author, totalPages: book.total_pages,
    position: Math.min(book.position, book.total_pages),
  };
}

export async function runLibrary(
  db: DbClient, userId: number, route: LibraryRoute, method: string, body: Record<string, unknown> | null,
) {
  try {
    if (route.kind === 'collection') {
      if (method === 'GET') return { status: 200, data: { books: (await listLibrary(db, userId)).map(libraryBook) } };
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
      const { book, history } = await readBookHistory(db, userId, route.bookId);
      const today = todayEAT();
      return { status: 200, data: { book: libraryBook(book), dates: [today, addDays(today, -1), addDays(today, -2)], history: history.map((entry) => ({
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
