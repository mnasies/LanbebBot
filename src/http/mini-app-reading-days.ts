import { isValidDateString, todayEAT } from '../core/date';
import type { DbClient } from '../core/db';
import { sanitizeText } from '../core/input';
import { getById } from '../core/models/challenge';
import { findByChallengeAndUser } from '../core/models/membership';
import {
  adjustFinalizedDay, getReadingDayPolicy, lastClosedReadingDate, listFinalizedReadingDays, readingDeadline,
} from '../core/services/reading-days';

export function readingDayRoute(path: string): number | null {
  const [, id] = /^\/api\/challenges\/(\d+)\/reading-days$/.exec(path) ?? [];
  const challengeId = Number(id);
  return Number.isSafeInteger(challengeId) && challengeId > 0 ? challengeId : null;
}

export async function runReadingDays(
  db: DbClient, challengeId: number, userId: number, method: string, params: URLSearchParams,
  body: Record<string, unknown> | null,
) {
  const missing = { status: 404, data: { error: 'not_found' } };
  const invalid = { status: 400, data: { error: 'invalid_field' } };
  const [challenge, viewer, policy] = await Promise.all([
    getById(db, challengeId), findByChallengeAndUser(db, challengeId, userId), getReadingDayPolicy(db, challengeId),
  ]);
  if (!challenge || viewer?.status !== 'approved' || !policy) return missing;
  const owner = challenge.owner_id === userId;
  if (method === 'POST') {
    if (!owner) return missing;
    const { membershipId, date, pages, reason } = body ?? {};
    const cleanReason = typeof reason === 'string' ? sanitizeText(reason) : '';
    if (typeof membershipId !== 'number' || !Number.isSafeInteger(membershipId) || membershipId < 1
      || typeof pages !== 'number' || !Number.isInteger(pages) || pages < 0 || pages > 2_500_000
      || typeof date !== 'string' || !isValidDateString(date) || !cleanReason || cleanReason.length > 300) return invalid;
    const result = await adjustFinalizedDay(db, { actorId: userId, challengeId, membershipId, date, pages, reason: cleanReason });
    return result ? { status: 200, data: { status: 'saved' } } : missing;
  }

  const rawPage = params.get('page') ?? '0';
  const page = Number(rawPage);
  const size = 12;
  if (!/^\d+$/.test(rawPage) || !Number.isSafeInteger(page * size)) return invalid;
  const now = new Date();
  const through = lastClosedReadingDate(challenge.grace_period_days, now);
  const rows = await listFinalizedReadingDays(db, challengeId, through, owner ? undefined : viewer.id, size + 1, page * size);
  const results = await Promise.all(rows.slice(0, size).map(async (row) => {
    const eligible = await db.all<{ id: number; readerId:number; name: string }>(
      `SELECT u.id readerId,f.membership_id AS id, TRIM(u.first_name || ' ' || COALESCE(u.last_name, '')) AS name
       FROM finalized_reading_days f JOIN memberships m ON m.id = f.membership_id JOIN users u ON u.id = m.user_id
       WHERE f.challenge_id = ? AND f.reading_date = ? ORDER BY f.membership_id`, [challengeId, row.date],
    );
    const recipients = eligible.filter((member) => member.id !== row.membershipId);
    return {
      ...row,
      readerId: eligible.find(member=>member.id===row.membershipId)!.readerId,
      recipientIds: row.outcome !== 'met' && row.penaltyBirr ? recipients.map(m=>m.readerId) : [],
      name: eligible.find((member) => member.id === row.membershipId)?.name ?? 'Member',
      recipients: row.outcome !== 'met' && row.penaltyBirr ? recipients.map((member) => member.name) : [],
    };
  }));
  return { status: 200, data: {
    results, next: rows.length > size, owner, policyFrom: policy.firstDate,
    deadline: readingDeadline(todayEAT(now), challenge.grace_period_days),
  } };
}
