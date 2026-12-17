import { addDays, todayEAT } from '../date';
import type { DbClient, DbStatementSpec } from '../db';

const ruleVersion = 1;

export function readingDeadline(date: string, graceDays: number): string {
  return new Date(`${addDays(date, graceDays + 1)}T00:00:00+03:00`).toISOString();
}

export function lastClosedReadingDate(graceDays: number, now: Date): string {
  return addDays(todayEAT(now), -1 - graceDays);
}

export type ReadingDayOutcome = 'met' | 'below' | 'none';

export interface FinalizedReadingDay {
  membershipId: number;
  date: string;
  goal: number;
  originalPages: number;
  pages: number;
  originalOutcome: ReadingDayOutcome;
  outcome: ReadingDayOutcome;
  penaltyBirr: number;
  ruleVersion: number;
  adjustmentReason: string | null;
}

export function getReadingDayPolicy(db: DbClient, challengeId: number) {
  return db.get<{ firstDate: string; nextDate: string }>(
    'SELECT first_date AS firstDate, next_date AS nextDate FROM reading_day_policy WHERE challenge_id = ?',
    [challengeId],
  );
}

function finalizeDay(challengeId: number, date: string, now: Date): DbStatementSpec {
  return {
    sql: `WITH args(challenge_id, target_date, rule_version, run_at) AS (VALUES (?, ?, ?, ?)),
    eligible_books AS (
      SELECT m.id AS membership_id, b.id AS commitment_id, c.penalty_birr, b.pages_per_day,
        b.total_pages - b.starting_page AS capacity
      FROM reading_day_policy policy
      JOIN challenges c ON c.id = policy.challenge_id
      JOIN memberships m ON m.challenge_id = c.id AND m.status = 'approved'
      JOIN commitments b ON b.membership_id = m.id
      CROSS JOIN args
      WHERE c.id = args.challenge_id AND policy.next_date = args.target_date AND c.start_date <= args.target_date
        AND (c.end_date IS NULL OR c.end_date >= args.target_date)
        AND (CASE WHEN m.user_id = c.owner_id
          THEN date(COALESCE(m.joined_at, m.created_at), '+3 hours')
          ELSE date(COALESCE(m.joined_at, m.created_at), '+1 day', '+3 hours') END) <= args.target_date
        AND date(b.created_at, '+3 hours') <= args.target_date
        AND (b.effective_on IS NULL OR b.effective_on <= args.target_date)
        AND (b.retired_on IS NULL OR b.retired_on > args.target_date)
        AND COALESCE((SELECT action FROM challenge_lifecycle
          WHERE challenge_id = c.id AND effective_date <= args.target_date AND action IN ('pause', 'resume')
          ORDER BY effective_date DESC, id DESC LIMIT 1), 'resume') <> 'pause'
    ),
    book_results AS (
      SELECT b.membership_id, b.penalty_birr,
        MIN(b.pages_per_day, MAX(0, b.capacity - COALESCE(SUM(CASE WHEN l.log_date < args.target_date THEN l.pages_read END), 0))) AS goal,
        COALESCE(SUM(CASE WHEN l.log_date = args.target_date THEN l.pages_read END), 0) AS pages
      FROM eligible_books b CROSS JOIN args LEFT JOIN reading_logs l ON l.commitment_id = b.commitment_id
        AND l.membership_id = b.membership_id AND l.log_date <= args.target_date
      GROUP BY b.commitment_id
    ),
    outcomes AS (
      SELECT membership_id, penalty_birr, SUM(goal) AS goal, SUM(pages) AS pages
      FROM book_results GROUP BY membership_id HAVING SUM(goal) > 0
    )
    INSERT INTO finalized_reading_days
      (challenge_id, membership_id, reading_date, goal, pages, penalty_birr, outcome, rule_version, finalized_at)
    SELECT args.challenge_id, membership_id, args.target_date, goal, pages, penalty_birr,
      CASE WHEN pages = 0 THEN 'none' WHEN pages < goal THEN 'below' ELSE 'met' END, args.rule_version, args.run_at
    FROM outcomes CROSS JOIN args WHERE 1
    ON CONFLICT(challenge_id, reading_date, membership_id) DO NOTHING`,
    params: [challengeId, date, ruleVersion, now.toISOString()],
  };
}

export async function finalizeDueReadingDays(db: DbClient, now = new Date(), limit = 16) {
  const day = todayEAT(now);
  let processed = 0;
  while (processed < limit) {
    const due = await db.get<{ id: number; date: string }>(
      `SELECT c.id, MAX(p.next_date, c.start_date) AS date FROM reading_day_policy p
       JOIN challenges c ON c.id = p.challenge_id
       WHERE p.next_date < ?
         AND MAX(p.next_date, c.start_date) <= date(?, '-' || (c.grace_period_days + 1) || ' days')
         AND (c.end_date IS NULL OR MAX(p.next_date, c.start_date) <= c.end_date)
       ORDER BY p.next_date, c.id LIMIT 1`, [day, day],
    );
    if (!due) break;
    // Skip any dates before the scheduled challenge start, then finalize an entire group in one transaction.
    await db.batch([
      {
        sql: `UPDATE reading_day_policy SET next_date = ? WHERE challenge_id = ? AND next_date < ?
            AND ? = (SELECT start_date FROM challenges WHERE id = ?)`,
        params: [due.date, due.id, due.date, due.date, due.id],
      },
      finalizeDay(due.id, due.date, now),
      {
        sql: `INSERT OR IGNORE INTO mini_app_notices
            (recipient_id, challenge_id, subject_membership_id, reading_date, kind, event_key, created_at)
          SELECT recipient.user_id, f.challenge_id, f.membership_id, f.reading_date, 'missed',
            'missed:' || f.challenge_id || ':' || f.membership_id || ':' || f.reading_date, ?
          FROM finalized_reading_days f JOIN memberships recipient ON recipient.challenge_id = f.challenge_id
          JOIN reading_day_policy p ON p.challenge_id = f.challenge_id AND p.next_date = f.reading_date
          WHERE f.challenge_id = ? AND f.reading_date = ? AND f.outcome = 'none' AND recipient.status = 'approved'`,
        params: [now.toISOString(), due.id, due.date],
      },
      {
        sql: `UPDATE reading_day_policy SET next_date = ? WHERE challenge_id = ? AND next_date = ?
          AND EXISTS (SELECT 1 FROM challenges c WHERE c.id = reading_day_policy.challenge_id
            AND c.start_date <= ? AND (c.end_date IS NULL OR c.end_date >= ?))`,
        params: [addDays(due.date, 1), due.id, due.date, due.date, due.date],
      },
    ]);
    processed++;
  }
  return processed;
}

export function listFinalizedReadingDays(
  db: DbClient, challengeId: number, through: string, membershipId?: number, limit = -1, offset = 0,
) {
  return db.all<FinalizedReadingDay>(
    `SELECT f.membership_id AS membershipId, f.reading_date AS date, f.goal, f.pages AS originalPages,
        COALESCE(a.pages, f.pages) AS pages, f.outcome AS originalOutcome, f.penalty_birr AS penaltyBirr,
        CASE WHEN a.id IS NULL THEN f.outcome WHEN a.pages = 0 THEN 'none'
          WHEN a.pages < f.goal THEN 'below' ELSE 'met' END AS outcome,
        f.rule_version AS ruleVersion, a.reason AS adjustmentReason
      FROM finalized_reading_days f LEFT JOIN reading_day_adjustments a ON a.id = (
        SELECT id FROM reading_day_adjustments WHERE challenge_id = f.challenge_id
          AND reading_date = f.reading_date AND membership_id = f.membership_id ORDER BY id DESC LIMIT 1
      )
      WHERE f.challenge_id = ? AND f.reading_date <= ? AND (? IS NULL OR f.membership_id = ?)
      ORDER BY f.reading_date DESC, f.membership_id LIMIT ? OFFSET ?`,
    [challengeId, through, membershipId ?? null, membershipId ?? null, limit, offset],
  );
}

export function adjustFinalizedDay(db: DbClient, input: {
  actorId: number; challengeId: number; membershipId: number; date: string; pages: number; reason: string;
}) {
  return db.get<{ id: number }>(
    `INSERT INTO reading_day_adjustments(challenge_id, membership_id, reading_date, actor_id, pages, reason, created_at)
     SELECT f.challenge_id, f.membership_id, f.reading_date, c.owner_id, ?, ?, ?
     FROM finalized_reading_days f JOIN challenges c ON c.id = f.challenge_id
     WHERE c.owner_id = ? AND f.challenge_id = ? AND f.membership_id = ? AND f.reading_date = ?
     RETURNING id`,
    [input.pages, input.reason, new Date().toISOString(), input.actorId, input.challengeId, input.membershipId, input.date],
  );
}
