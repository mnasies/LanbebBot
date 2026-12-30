import { todayEAT } from '../date';
import type { DbClient } from '../db';

export interface ReadingReminder {
  date: string;
  relative: 'today' | 'yesterday';
  challengeId: number | null;
  challengeName: string | null;
  bookId: number;
  bookTitle: string;
}

export async function listReadingReminders(db: DbClient, userId: number, now = new Date()): Promise<ReadingReminder[]> {
  const today = todayEAT(now);
  const pref = await db.get<{ timezone: string }>('SELECT timezone FROM reader_preferences WHERE user_id=?', [userId]);
  const hour = Number(new Intl.DateTimeFormat('en', { timeZone: pref?.timezone ?? 'Africa/Addis_Ababa',
    hour: '2-digit', hourCycle: 'h23' }).format(now));
  return db.all<ReadingReminder>(
    `WITH opted_in AS (
      SELECT s.user_id, s.hour_eat, ? AS today, ? AS current_hour
      FROM mini_app_reminder_settings s WHERE s.user_id = ? AND s.hour_eat IS NOT NULL
    ), days AS (
      SELECT user_id, today, today AS date, 'today' AS relative FROM opted_in WHERE current_hour >= hour_eat
      UNION ALL
      SELECT user_id, today, date(today, '-1 day'), 'yesterday' FROM opted_in
    ), eligible_group_books AS (
      SELECT d.date, d.relative, c.id AS challengeId, c.name AS challengeName,
        m.id AS membership_id, b.id AS bookId
      FROM days d JOIN memberships m ON m.user_id = d.user_id AND m.status = 'approved'
      JOIN challenges c ON c.id = m.challenge_id
      JOIN commitments b ON b.membership_id = m.id
      LEFT JOIN reading_day_policy policy ON policy.challenge_id = c.id
      LEFT JOIN library_book_progress book ON book.id = b.library_book_id AND book.user_id = d.user_id
      WHERE c.start_date <= d.date AND (c.end_date IS NULL OR c.end_date >= d.date)
        AND d.date >= date(d.today, '-' || c.grace_period_days || ' days')
        AND (policy.next_date IS NULL OR policy.next_date <= d.date)
        AND ((c.status = 'active' AND c.archived_on IS NULL) OR (policy.challenge_id IS NOT NULL AND d.relative = 'yesterday'))
        AND date(b.created_at, '+3 hours') <= d.date
        AND (b.effective_on IS NULL OR b.effective_on <= d.date)
        AND (b.retired_on IS NULL OR b.retired_on > d.date)
        AND EXISTS (SELECT 1 FROM membership_periods p WHERE p.membership_id = m.id
          AND p.starts_on <= d.date AND (p.ends_before IS NULL OR p.ends_before > d.date))
        AND COALESCE((SELECT action FROM challenge_lifecycle
          WHERE challenge_id = c.id AND effective_date <= d.date AND action IN ('pause', 'resume')
          ORDER BY effective_date DESC, id DESC LIMIT 1), 'resume') <> 'pause'
        AND (book.id IS NULL OR book.position < book.total_pages)
        AND b.total_pages - b.starting_page > COALESCE((
          SELECT SUM(l.pages_read) FROM reading_logs l WHERE l.commitment_id = b.id AND l.log_date < d.date
        ), 0)
    ), group_candidates AS (
      SELECT g.date, g.relative, g.challengeId, g.challengeName, MIN(g.bookId) AS bookId
      FROM eligible_group_books g
      WHERE NOT EXISTS (
        SELECT 1 FROM reading_logs l WHERE l.membership_id = g.membership_id AND l.log_date = g.date AND l.pages_read > 0
      )
      GROUP BY g.date, g.challengeId
    ), personal_candidates AS (
      SELECT d.date, d.relative, MAX(b.id) AS bookId
      FROM days d JOIN library_book_progress b ON b.user_id = d.user_id
      WHERE b.archived=0 AND b.position < b.total_pages AND date(b.created_at, '+3 hours') <= d.date
        AND NOT EXISTS (SELECT 1 FROM eligible_group_books g WHERE g.date = d.date)
        AND NOT EXISTS (
          SELECT 1 FROM commitments k JOIN memberships m ON m.id = k.membership_id
          JOIN challenges c ON c.id = m.challenge_id
          WHERE k.library_book_id = b.id AND m.user_id = d.user_id AND m.status = 'approved'
            AND c.status IN ('active', 'paused') AND c.archived_on IS NULL
            AND c.start_date <= d.date AND (c.end_date IS NULL OR c.end_date >= d.date)
            AND date(k.created_at, '+3 hours') <= d.date
            AND (k.effective_on IS NULL OR k.effective_on <= d.date)
            AND (k.retired_on IS NULL OR k.retired_on > d.date)
        )
        AND NOT EXISTS (
          SELECT 1 FROM personal_reading_logs l JOIN library_books p ON p.id = l.book_id
          WHERE p.user_id = d.user_id AND l.log_date = d.date AND l.pages_read > 0
        )
        AND NOT EXISTS (
          SELECT 1 FROM reading_logs l JOIN memberships m ON m.id = l.membership_id
          WHERE m.user_id = d.user_id AND l.log_date = d.date AND l.pages_read > 0
        )
      GROUP BY d.date
    )
    SELECT g.date, g.relative, g.challengeId, g.challengeName, g.bookId, b.book_title AS bookTitle
    FROM group_candidates g JOIN commitments b ON b.id = g.bookId
    UNION ALL
    SELECT p.date, p.relative, NULL, NULL, p.bookId, b.title
    FROM personal_candidates p JOIN library_books b ON b.id = p.bookId
    ORDER BY date, challengeName`,
    [today, hour, userId],
  );
}
