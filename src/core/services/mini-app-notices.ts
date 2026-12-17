import { todayEAT } from '../date';
import type { DbClient } from '../db';

const visible = `n.recipient_id = ? AND (
  (n.kind = 'request' AND c.owner_id = n.recipient_id)
  OR (n.kind IN ('approved', 'rejected') AND subject.user_id = n.recipient_id)
  OR EXISTS (SELECT 1 FROM memberships member
    WHERE member.challenge_id = n.challenge_id AND member.user_id = n.recipient_id AND member.status = 'approved')
)`;

export async function listNotices(db: DbClient, userId: number, before?: number) {
  const items = await db.all<{
    id: number; kind: string; challengeId: number; challengeName: string; memberName: string | null;
    date: string; read: number; corrected: number;
  }>(
    `SELECT n.id, n.kind, c.id AS challengeId, c.name AS challengeName, n.reading_date AS date,
        (n.read_at IS NOT NULL) AS read, TRIM(u.first_name || ' ' || COALESCE(u.last_name, '')) AS memberName,
        COALESCE((SELECT pages > 0 FROM reading_day_adjustments a
          WHERE a.challenge_id = n.challenge_id AND a.membership_id = n.subject_membership_id AND a.reading_date = n.reading_date
          ORDER BY a.id DESC LIMIT 1), 0) AS corrected
     FROM mini_app_notices n JOIN challenges c ON c.id = n.challenge_id
     LEFT JOIN memberships subject ON subject.id = n.subject_membership_id LEFT JOIN users u ON u.id = subject.user_id
     WHERE ${visible} AND (? IS NULL OR n.id < ?) ORDER BY n.id DESC LIMIT 21`,
    [userId, before ?? null, before ?? null],
  );
  const page = items.slice(0, 20);
  const setting = await db.get<{ hour: number | null }>('SELECT hour_eat AS hour FROM mini_app_reminder_settings WHERE user_id = ?', [userId]);
  return {
    notices: page.map((item) => ({ ...item, read: Boolean(item.read), corrected: Boolean(item.corrected) })),
    next: items.length > 20 ? page.at(-1)?.id ?? null : null,
    reminderHour: setting?.hour ?? null,
  };
}

export function readNotice(db: DbClient, userId: number, id: number) {
  return db.get<{ id: number }>(
    `UPDATE mini_app_notices SET read_at = COALESCE(read_at, ?) WHERE id = ? AND id IN (
      SELECT n.id FROM mini_app_notices n JOIN challenges c ON c.id = n.challenge_id
      LEFT JOIN memberships subject ON subject.id = n.subject_membership_id WHERE ${visible} AND n.id = ?
    ) RETURNING id`, [new Date().toISOString(), id, userId, id],
  );
}

export function setReminderHour(db: DbClient, userId: number, hour: number | null) {
  return db.run(
    `INSERT INTO mini_app_reminder_settings (user_id, hour_eat) VALUES (?, ?)
     ON CONFLICT(user_id) DO UPDATE SET hour_eat = excluded.hour_eat`, [userId, hour],
  );
}

export function createDueReminders(db: DbClient, now = new Date()) {
  const date = todayEAT(now);
  const hour = (now.getUTCHours() + 3) % 24;
  return db.run(
    `WITH args(target_date, target_hour, run_at) AS (VALUES (?, ?, ?)), eligible_books AS (
      SELECT m.id AS member_id, m.user_id, c.id AS challenge_id, b.id, b.pages_per_day,
        b.total_pages - b.starting_page AS capacity
      FROM mini_app_reminder_settings s JOIN memberships m ON m.user_id = s.user_id AND m.status = 'approved'
      JOIN commitments b ON b.membership_id = m.id JOIN challenges c ON c.id = m.challenge_id
      JOIN reading_day_policy p ON p.challenge_id = c.id CROSS JOIN args
      WHERE p.first_date <= args.target_date AND s.hour_eat <= args.target_hour AND c.status = 'active' AND c.archived_on IS NULL AND c.start_date <= args.target_date
        AND (c.end_date IS NULL OR c.end_date >= args.target_date) AND (b.effective_on IS NULL OR b.effective_on <= args.target_date)
        AND (b.retired_on IS NULL OR b.retired_on > args.target_date)
        AND (m.user_id = c.owner_id OR date(COALESCE(m.joined_at, m.created_at), '+3 hours') < args.target_date)
        AND NOT EXISTS (SELECT 1 FROM mini_app_notices n WHERE n.recipient_id = m.user_id
          AND n.event_key = 'reminder:' || c.id || ':' || args.target_date)
    ),
    daily AS (
      SELECT b.member_id, b.user_id, b.challenge_id,
        MIN(b.pages_per_day, MAX(0, b.capacity - COALESCE(SUM(CASE WHEN l.log_date < args.target_date THEN l.pages_read END), 0))) AS goal,
        COALESCE(SUM(CASE WHEN l.log_date = args.target_date THEN l.pages_read END), 0) AS pages
      FROM eligible_books b CROSS JOIN args LEFT JOIN reading_logs l ON l.commitment_id = b.id AND l.membership_id = b.member_id
        AND l.log_date <= args.target_date GROUP BY b.id
    )
    INSERT OR IGNORE INTO mini_app_notices(recipient_id, challenge_id, reading_date, kind, event_key, created_at)
    SELECT user_id, challenge_id, args.target_date, 'reminder', 'reminder:' || challenge_id || ':' || args.target_date, args.run_at
    FROM daily CROSS JOIN args GROUP BY member_id HAVING SUM(pages) < SUM(goal)
    ORDER BY MIN(member_id) LIMIT 60`,
    [date, hour, now.toISOString()],
  );
}
