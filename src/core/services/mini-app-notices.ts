import type { DbClient } from '../db';
import { listReadingReminders } from './reading-reminders';

const visible = `n.recipient_id = ? AND (
  (n.kind = 'request' AND c.owner_id = n.recipient_id)
  OR (n.kind IN ('approved', 'rejected') AND subject.user_id = n.recipient_id)
  OR EXISTS (SELECT 1 FROM memberships member
    WHERE member.challenge_id = n.challenge_id AND member.user_id = n.recipient_id AND member.status = 'approved')
)`;

export async function listNotices(db: DbClient, userId: number, before?: number) {
  const [items, setting, reminders] = await Promise.all([db.all<{
    id: number; kind: string; challengeId: number; challengeName: string; readerId:number|null; memberName: string | null;
    date: string; read: number; corrected: number;
  }>(
    `SELECT u.id readerId,n.id, n.kind, c.id AS challengeId, c.name AS challengeName, n.reading_date AS date,
        (n.read_at IS NOT NULL) AS read, TRIM(u.first_name || ' ' || COALESCE(u.last_name, '')) AS memberName,
        COALESCE((SELECT pages > 0 FROM reading_day_adjustments a
          WHERE a.challenge_id = n.challenge_id AND a.membership_id = n.subject_membership_id AND a.reading_date = n.reading_date
          ORDER BY a.id DESC LIMIT 1), 0) AS corrected
     FROM mini_app_notices n JOIN challenges c ON c.id = n.challenge_id
     LEFT JOIN memberships subject ON subject.id = n.subject_membership_id LEFT JOIN users u ON u.id = subject.user_id
     WHERE ${visible} AND n.kind <> 'reminder' AND (? IS NULL OR n.id < ?) ORDER BY n.id DESC LIMIT 21`,
    [userId, before ?? null, before ?? null],
  ), db.get<{ hour: number | null }>('SELECT hour_eat AS hour FROM mini_app_reminder_settings WHERE user_id = ?', [userId]),
  before === undefined ? listReadingReminders(db, userId) : []]);
  const page = items.slice(0, 20);
  return {
    notices: page.map((item) => ({ ...item, read: Boolean(item.read), corrected: Boolean(item.corrected) })),
    next: items.length > 20 ? page.at(-1)?.id ?? null : null,
    reminderHour: setting?.hour ?? null,
    reminders,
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
     ON CONFLICT(user_id) DO UPDATE SET hour_eat = excluded.hour_eat, next_check = 0`, [userId, hour],
  );
}
