import { addDays, dateRange, todayEAT } from '../date';
import type { DbClient } from '../db';
import { findByChallengeAndUser } from '../models/membership';
import { listReadingHistoryChallenges } from './library';

export type StatsPeriod = 12 | 26 | 52;

type ReadingScope = { kind: 'personal'; source: 'all' | 'personal' | number }
  | { kind: 'group'; challengeId: number };

export async function readReadingStats(db: DbClient, userId: number, scope: ReadingScope, weeks: StatsPeriod, now = new Date()) {
  const today = todayEAT(now);
  // Include this calendar week and the preceding full weeks.
  const weekday = new Date(today + 'T00:00:00Z').getUTCDay();
  const firstDay = addDays(today, -(weekday + 6) % 7 - (weeks - 1) * 7);
  const groupId = scope.kind === 'group' ? scope.challengeId : null;
  if (groupId !== null && (await findByChallengeAndUser(db, groupId, userId))?.status !== 'approved') return null;
  const source = scope.kind === 'personal' ? scope.source : groupId;
  const [rows, challenges] = await Promise.all([
    db.all<{ date: string; pages: number }>(
      `WITH entries AS (
        SELECT l.log_date AS date, l.pages_read AS pages
        FROM personal_reading_logs l JOIN library_books b ON b.id = l.book_id
        WHERE b.user_id = ? AND l.log_date BETWEEN ? AND ? AND ? IN ('all', 'personal')
        UNION ALL
        SELECT l.log_date, l.pages_read FROM reading_logs l JOIN memberships m ON m.id = l.membership_id
        WHERE l.log_date BETWEEN ? AND ? AND (
          (? IS NULL AND m.user_id = ? AND (? = 'all' OR m.challenge_id = ?))
          OR (? IS NOT NULL AND m.challenge_id = ? AND EXISTS (
            SELECT 1 FROM memberships viewer WHERE viewer.challenge_id = m.challenge_id
              AND viewer.user_id = ? AND viewer.status = 'approved'
          ))
        )
      )
      SELECT date, SUM(pages) AS pages FROM entries GROUP BY date HAVING SUM(pages) > 0 ORDER BY date`,
      [userId, firstDay, today, source, firstDay, today, groupId, userId, source, source, groupId, groupId, userId],
    ),
    groupId === null ? listReadingHistoryChallenges(db, userId) : [],
  ]);
  const amounts = new Map(rows.map(({ date, pages }) => [date, pages]));
  const days = dateRange(firstDay, today).map((date) => ({ date, pages: amounts.get(date) ?? 0 }));
  const totalPages = rows.reduce((total, day) => total + day.pages, 0);
  let streak = 0;
  let bestStreak = 0;
  for (const day of days) {
    streak = day.pages > 0 ? streak + 1 : 0;
    bestStreak = Math.max(streak, bestStreak);
  }
  return {
    firstDay, today, days, challenges, totalPages, readingDays: rows.length, bestStreak,
    averagePages: rows.length ? Math.round(totalPages / rows.length) : 0,
  };
}
