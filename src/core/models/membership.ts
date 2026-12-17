// Data access: membership queries (create, update status, list by challenge/user).
import type { DbClient } from '../db';
import type { Membership, MembershipStatus } from '../types';

export async function findById(db: DbClient, id: number): Promise<Membership | null> {
  return db.get<Membership>('SELECT * FROM memberships WHERE id = ?', [id]);
}

export async function findByChallengeAndUser(
  db: DbClient,
  challengeId: number,
  userId: number
): Promise<Membership | null> {
  return db.get<Membership>(
    'SELECT * FROM memberships WHERE challenge_id = ? AND user_id = ?',
    [challengeId, userId]
  );
}

export async function listByChallenge(
  db: DbClient,
  challengeId: number,
  status?: MembershipStatus
): Promise<Membership[]> {
  if (status) {
    return db.all<Membership>(
      'SELECT * FROM memberships WHERE challenge_id = ? AND status = ? ORDER BY created_at ASC, id ASC',
      [challengeId, status]
    );
  }
  return db.all<Membership>(
    'SELECT * FROM memberships WHERE challenge_id = ? ORDER BY created_at ASC, id ASC',
    [challengeId]
  );
}

export async function createOrResetPending(
  db: DbClient,
  challengeId: number,
  userId: number
): Promise<Membership> {
  const now = new Date().toISOString();
  const existing = await findByChallengeAndUser(db, challengeId, userId);

  if (existing) {
    await db.run(
      `UPDATE memberships
       SET status = 'pending', joined_at = NULL, created_at = ?
       WHERE id = ?`,
      [now, existing.id]
    );

    return {
      ...existing,
      status: 'pending',
      joined_at: null,
      created_at: now,
    };
  }

  const result = await db.run(
    `INSERT INTO memberships (challenge_id, user_id, status, joined_at, created_at)
     VALUES (?, ?, 'pending', NULL, ?)`,
    [challengeId, userId, now]
  );

  return {
    id: Number(result.lastRowId),
    challenge_id: challengeId,
    user_id: userId,
    status: 'pending',
    joined_at: null,
    created_at: now,
  };
}

export async function updateStatus(
  db: DbClient,
  membershipId: number,
  status: MembershipStatus,
  expectedStatus?: MembershipStatus,
  reviewDate?: string,
): Promise<Membership | null> {
  return db.get<Membership>(
    `UPDATE memberships
      SET status = ?, joined_at = CASE WHEN ? = 'approved' THEN ? ELSE joined_at END
      WHERE id = ? AND (? IS NULL OR status = ?) AND (? IS NULL OR EXISTS (
        SELECT 1 FROM challenges c WHERE c.id = memberships.challenge_id AND c.status = 'active' AND c.archived_on IS NULL
          AND (c.end_date IS NULL OR c.end_date >= ?)
      )) RETURNING *`,
    [status, status, new Date().toISOString(), membershipId, expectedStatus ?? null, expectedStatus ?? null,
      reviewDate ?? null, reviewDate ?? null]
  );
}
