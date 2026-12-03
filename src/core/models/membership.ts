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
  status: MembershipStatus
): Promise<Membership | null> {
  const existing = await findById(db, membershipId);
  if (!existing) {
    return null;
  }

  const joinedAt = status === 'approved' ? new Date().toISOString() : existing.joined_at;

  await db.run('UPDATE memberships SET status = ?, joined_at = ? WHERE id = ?', [
    status,
    joinedAt,
    membershipId,
  ]);

  return {
    ...existing,
    status,
    joined_at: joinedAt,
  };
}
