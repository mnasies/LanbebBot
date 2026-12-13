import { addDays } from '../core/date';
import type { DbClient } from '../core/db';
import { sanitizeText } from '../core/input';
import {
  getEditableLog, getReadingOptions, listApprovedChallengesForUser, logReading, ReadingLogError,
} from '../core/services/reading-log';

type LoggingRoute =
  | { kind: 'challenges'; allow: 'GET' }
  | { kind: 'books'; allow: 'GET'; challengeId: number }
  | { kind: 'entry'; allow: 'GET, PUT'; challengeId: number; commitmentId: number; date: string };

export function loggingRoute(path: string): LoggingRoute | null {
  if (path === '/api/me/loggable-challenges') return { kind: 'challenges', allow: 'GET' };
  const [, challenge, operation, commitment, date] = /^\/api\/challenges\/(\d+)\/(my-commitments|logs(?:\/(\d+)\/([^/]+))?)$/.exec(path) ?? [];
  const challengeId = Number(challenge);
  if (!Number.isSafeInteger(challengeId) || challengeId < 1) return null;
  if (operation === 'my-commitments') return { kind: 'books', allow: 'GET', challengeId };
  const commitmentId = Number(commitment);
  if (!Number.isSafeInteger(commitmentId) || commitmentId < 1 || !date) return null;
  return { kind: 'entry', allow: 'GET, PUT', challengeId, commitmentId, date };
}

export async function runLogging(
  db: DbClient, userId: number, route: LoggingRoute, method: string, body: Record<string, unknown> | null,
) {
  try {
    if (route.kind === 'challenges') {
      const items = await listApprovedChallengesForUser(db, userId);
      return { status: 200, data: { challenges: items.map(({ challenge }) => ({ id: challenge.id, name: challenge.name })) } };
    }
    if (route.kind === 'books') {
      const { challenge, commitments, today } = await getReadingOptions(db, route.challengeId, userId);
      return { status: 200, data: {
        name: challenge.name,
        firstDate: challenge.start_date,
        lastDate: challenge.end_date && challenge.end_date < today ? challenge.end_date : today,
        dates: [today, addDays(today, -1), addDays(today, -2)],
        books: commitments.map((book) => ({ id: book.id, title: book.book_title, pagesPerDay: book.pages_per_day })),
      } };
    }
    const input = { userId, challengeId: route.challengeId, commitmentId: route.commitmentId, logDate: route.date };
    if (method === 'GET') {
      const { existing } = await getEditableLog(db, input);
      return { status: 200, data: { entry: existing ? { pagesRead: existing.pages_read, note: existing.note } : null } };
    }
    const pagesRead = body?.['pagesRead'];
    const note = body?.['note'];
    if (typeof pagesRead !== 'number' || (note != null && typeof note !== 'string')) {
      throw new ReadingLogError('invalid_field', 'Enter a page count and an optional text note.');
    }
    const saved = await logReading(db, { ...input, pagesRead, note: note ? sanitizeText(note) : null });
    return { status: 200, data: {
      entry: { pagesRead: saved.log.pages_read, note: saved.log.note },
      date: saved.log.log_date, wasUpdate: saved.wasUpdate,
      totalPagesOnDate: saved.totalPagesOnDate, dailyTarget: saved.dailyTarget, targetMet: saved.targetMet,
    } };
  } catch (error) {
    if (!(error instanceof ReadingLogError)) throw error;
    return {
      status: error.code === 'not_found' ? 404 : error.code === 'closed' ? 409 : 400,
      data: { error: error.code, reasons: error.code === 'not_found' ? undefined : [error.message] },
    };
  }
}
