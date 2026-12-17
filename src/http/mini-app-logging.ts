import { addDays, todayEAT } from '../core/date';
import type { DbClient } from '../core/db';
import { sanitizeText } from '../core/input';
import type { MiniAppTodayChallenge } from '../mini-app/contracts';
import {
  getEditableLog, getReadingOptions, listApprovedChallengesForUser, logReading, ReadingLogError,
} from '../core/services/reading-log';

type LoggingRoute =
  | { kind: 'today'; allow: 'GET' }
  | { kind: 'challenges'; allow: 'GET' }
  | { kind: 'books'; allow: 'GET'; challengeId: number }
  | { kind: 'entry'; allow: 'GET, PUT'; challengeId: number; commitmentId: number; date: string };

export function loggingRoute(path: string): LoggingRoute | null {
  if (path === '/api/me/today') return { kind: 'today', allow: 'GET' };
  if (path === '/api/me/loggable-challenges') return { kind: 'challenges', allow: 'GET' };
  const [, challenge, operation, commitment, date] = /^\/api\/challenges\/(\d+)\/(my-commitments|logs(?:\/(\d+)\/([^/]+))?)$/.exec(path) ?? [];
  const challengeId = Number(challenge);
  if (!Number.isSafeInteger(challengeId) || challengeId < 1) return null;
  if (operation === 'my-commitments') return { kind: 'books', allow: 'GET', challengeId };
  const commitmentId = Number(commitment);
  if (!Number.isSafeInteger(commitmentId) || commitmentId < 1 || !date) return null;
  return { kind: 'entry', allow: 'GET, PUT', challengeId, commitmentId, date };
}

type TodayRow = {
  id: number;
  name: string;
  pending: number;
} & ({ bookId: null } | {
  bookId: number;
  title: string;
  totalPages: number;
  pagesPerDay: number;
  pagesLogged: number;
  pagesToday: number;
  loggedToday: number;
});

async function readToday(db: DbClient, userId: number) {
  const date = todayEAT();
  const rows = await db.all<TodayRow>(
    `SELECT c.id, c.name, m.status = 'pending' AS pending,
      b.id AS bookId, b.book_title AS title, b.total_pages AS totalPages, b.pages_per_day AS pagesPerDay,
      COALESCE(SUM(l.pages_read), 0) AS pagesLogged,
      COALESCE(SUM(CASE WHEN l.log_date = ? THEN l.pages_read ELSE 0 END), 0) AS pagesToday,
      COUNT(CASE WHEN l.log_date = ? THEN 1 END) AS loggedToday
    FROM memberships m
    JOIN challenges c ON c.id = m.challenge_id
    LEFT JOIN commitments b ON b.membership_id = m.id AND m.status = 'approved'
    LEFT JOIN reading_logs l ON l.membership_id = m.id AND l.commitment_id = b.id AND l.log_date <= ?
    WHERE m.user_id = ? AND m.status IN ('approved', 'pending') AND c.status = 'active' AND c.archived_on IS NULL
      AND (m.status = 'pending' OR (c.start_date <= ? AND (c.end_date IS NULL OR c.end_date >= ?)))
    GROUP BY c.id, m.id, b.id
    ORDER BY c.created_at DESC, c.id DESC, b.id ASC`,
    [date, date, date, userId, date, date],
  );
  const challenges = new Map<number, MiniAppTodayChallenge>();
  for (const row of rows) {
    let challenge = challenges.get(row.id);
    if (!challenge) {
      challenge = { id: row.id, name: row.name, pending: Boolean(row.pending), books: [], dailyTarget: 0, pagesToday: 0 };
      challenges.set(row.id, challenge);
    }
    if (row.bookId === null) continue;
    challenge.books.push({
      id: row.bookId, title: row.title, totalPages: row.totalPages,
      pagesLogged: row.pagesLogged, loggedToday: Boolean(row.loggedToday),
    });
    challenge.dailyTarget += row.pagesPerDay;
    challenge.pagesToday += row.pagesToday;
  }
  return { date, challenges: [...challenges.values()] };
}

export async function runLogging(
  db: DbClient, userId: number, route: LoggingRoute, method: string, body: Record<string, unknown> | null,
) {
  try {
    if (route.kind === 'today') return { status: 200, data: await readToday(db, userId) };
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
    const saved = await logReading(db, {
      ...input, pagesRead, note: note ? sanitizeText(note) : null, preserveNote: note === undefined,
    });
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
