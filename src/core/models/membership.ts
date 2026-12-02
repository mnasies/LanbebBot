// Data access: membership queries (create, update status, list by challenge/user).
import { getDb } from '../db';
import type { Membership, MembershipStatus } from '../types';

export function findById(id: number): Membership | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM memberships WHERE id = ?')
    .get(id) as Membership | undefined;
  return row ?? null;
}

export function findByChallengeAndUser(
  challengeId: number,
  userId: number
): Membership | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM memberships WHERE challenge_id = ? AND user_id = ?')
    .get(challengeId, userId) as Membership | undefined;
  return row ?? null;
}

export function listByChallenge(
  challengeId: number,
  status?: MembershipStatus
): Membership[] {
  const db = getDb();
  if (status) {
    return db
      .prepare(
        'SELECT * FROM memberships WHERE challenge_id = ? AND status = ? ORDER BY created_at ASC, id ASC'
      )
      .all(challengeId, status) as Membership[];
  }
  return db
    .prepare(
      'SELECT * FROM memberships WHERE challenge_id = ? ORDER BY created_at ASC, id ASC'
    )
    .all(challengeId) as Membership[];
}

export function createOrResetPending(challengeId: number, userId: number): Membership {
  const db = getDb();
  const now = new Date().toISOString();
  const existing = findByChallengeAndUser(challengeId, userId);

  if (existing) {
    db.prepare(
      `UPDATE memberships
       SET status = 'pending', joined_at = NULL, created_at = ?
       WHERE id = ?`
    ).run(now, existing.id);

    return {
      ...existing,
      status: 'pending',
      joined_at: null,
      created_at: now,
    };
  }

  const result = db
    .prepare(
      `INSERT INTO memberships (challenge_id, user_id, status, joined_at, created_at)
       VALUES (?, ?, 'pending', NULL, ?)`
    )
    .run(challengeId, userId, now);

  return {
    id: Number(result.lastInsertRowid),
    challenge_id: challengeId,
    user_id: userId,
    status: 'pending',
    joined_at: null,
    created_at: now,
  };
}

export function updateStatus(
  membershipId: number,
  status: MembershipStatus
): Membership | null {
  const db = getDb();
  const existing = findById(membershipId);
  if (!existing) {
    return null;
  }

  const joinedAt = status === 'approved' ? new Date().toISOString() : existing.joined_at;

  db.prepare(
    `UPDATE memberships SET status = ?, joined_at = ? WHERE id = ?`
  ).run(status, joinedAt, membershipId);

  return {
    ...existing,
    status,
    joined_at: joinedAt,
  };
}
