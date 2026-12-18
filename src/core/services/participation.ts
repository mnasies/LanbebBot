import { addDays, todayEAT } from '../date';
import type { DbClient } from '../db';

export function inviteInventory(db: DbClient, challengeId: number, ownerId: number) {
  return db.all<{ id: number; expiresAt: string | null; maxUses: number | null; useCount: number; revokedAt: string | null }>(
    `SELECT i.id, i.expires_at AS expiresAt, i.max_uses AS maxUses, i.use_count AS useCount, i.revoked_at AS revokedAt
     FROM invite_links i JOIN challenges c ON c.id = i.challenge_id
     WHERE c.id = ? AND c.owner_id = ? ORDER BY i.id DESC LIMIT 30`, [challengeId, ownerId],
  );
}

export function revokeInvite(db: DbClient, challengeId: number, ownerId: number, inviteId: number) {
  return db.get<{ id: number }>(
    `UPDATE invite_links SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ? AND challenge_id = ?
       AND EXISTS (SELECT 1 FROM challenges c WHERE c.id = invite_links.challenge_id AND c.owner_id = ?)
     RETURNING id`, [new Date().toISOString(), inviteId, challengeId, ownerId],
  );
}

export async function closeParticipation(db: DbClient, input: {
  challengeId: number; actorId: number; membershipId?: number; reason: 'withdraw' | 'leave' | 'remove';
}) {
  const { challengeId, actorId, membershipId, reason } = input;
  const today = todayEAT();
  const date = reason === 'withdraw' ? today : addDays(today, 1);
  const [result] = await db.batch([
    {
      sql: `UPDATE memberships SET status = 'left', left_on = ?
        WHERE challenge_id = ? AND status = ? AND (
          (? = 'remove' AND id = ?) OR (? <> 'remove' AND user_id = ?)
        ) AND EXISTS (
          SELECT 1 FROM challenges c LEFT JOIN reading_day_policy p ON p.challenge_id = c.id
          WHERE c.id = memberships.challenge_id AND c.owner_id <> memberships.user_id
            AND (? <> 'remove' OR c.owner_id = ?)
            AND (? = 'withdraw' OR c.penalty_birr = 0 OR p.first_date <= date(c.created_at, '+3 hours'))
        )`,
      params: [date, challengeId, reason === 'withdraw' ? 'pending' : 'approved',
        reason, membershipId ?? null, reason, actorId, reason, actorId, reason],
    },
    {
      sql: `UPDATE commitments SET retired_on = ? WHERE retired_on IS NULL AND changes() = 1
        AND membership_id = (
          SELECT id FROM memberships WHERE challenge_id = ?
            AND ((? = 'remove' AND id = ?) OR (? <> 'remove' AND user_id = ?))
        )`,
      params: [date, challengeId, reason, membershipId ?? null, reason, actorId],
    },
  ]);
  return Boolean(result?.changes);
}
