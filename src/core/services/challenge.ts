// Business logic: challenge creation, rules, invite tokens.
import crypto from 'node:crypto';
import { getDb } from '../db';
import { isValidDateString } from '../date';
import type {
  Challenge,
  ChallengeRule,
  ChallengeVisibility,
  InviteLink,
  RuleType,
  User,
} from '../types';

export interface CreateChallengeInput {
  ownerId: number;
  name: string;
  description?: string | null;
  penaltyBirr: number;
  startDate: string; // YYYY-MM-DD in EAT
  endDate?: string | null;
  gracePeriodDays?: number;
  visibility?: ChallengeVisibility;
}

export interface RuleInput {
  ruleType: RuleType;
  params: Record<string, unknown>;
}

export interface ChallengeDetails {
  challenge: Challenge;
  rules: ChallengeRule[];
  owner: User | null;
  memberCount: number;
}

export type InviteLookupResult =
  | { status: 'ok'; invite: InviteLink; details: ChallengeDetails }
  | { status: 'not_found' }
  | { status: 'expired' }
  | { status: 'max_uses_reached' };

/**
 * Creates a challenge and auto-approves the owner as a member.
 */
export function createChallenge(input: CreateChallengeInput): Challenge {
  const name = input.name.trim();
  if (!name) {
    throw new Error('Challenge name cannot be empty.');
  }
  if (!Number.isInteger(input.penaltyBirr) || input.penaltyBirr <= 0) {
    throw new Error('Penalty must be a positive integer (birr).');
  }
  if (!isValidDateString(input.startDate)) {
    throw new Error('Start date must be a valid YYYY-MM-DD date.');
  }
  if (input.endDate && !isValidDateString(input.endDate)) {
    throw new Error('End date must be a valid YYYY-MM-DD date.');
  }

  const gracePeriodDays = input.gracePeriodDays ?? 0;
  if (!Number.isInteger(gracePeriodDays) || gracePeriodDays < 0) {
    throw new Error('Grace period must be a non-negative integer.');
  }

  const visibility: ChallengeVisibility = input.visibility ?? 'private';
  const now = new Date().toISOString();
  const db = getDb();

  const tx = db.transaction((): Challenge => {
    const result = db
      .prepare(
        `INSERT INTO challenges (
          owner_id, name, description, penalty_birr,
          start_date, end_date, grace_period_days, visibility, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`
      )
      .run(
        input.ownerId,
        name,
        input.description?.trim() || null,
        input.penaltyBirr,
        input.startDate,
        input.endDate ?? null,
        gracePeriodDays,
        visibility,
        now
      );

    const challengeId = Number(result.lastInsertRowid);

    // Owner is automatically an approved member on creation.
    db.prepare(
      `INSERT INTO memberships (challenge_id, user_id, status, joined_at, created_at)
       VALUES (?, ?, 'approved', ?, ?)`
    ).run(challengeId, input.ownerId, now, now);

    return {
      id: challengeId,
      owner_id: input.ownerId,
      name,
      description: input.description?.trim() || null,
      penalty_birr: input.penaltyBirr,
      start_date: input.startDate,
      end_date: input.endDate ?? null,
      grace_period_days: gracePeriodDays,
      visibility,
      status: 'active',
      created_at: now,
    };
  });

  return tx();
}

/**
 * Attaches one or more rules to a challenge.
 */
export function addRules(challengeId: number, rules: RuleInput[]): ChallengeRule[] {
  if (rules.length === 0) {
    return [];
  }

  const db = getDb();
  const insert = db.prepare(
    `INSERT INTO challenge_rules (challenge_id, rule_type, params) VALUES (?, ?, ?)`
  );

  const tx = db.transaction((items: RuleInput[]): ChallengeRule[] => {
    const inserted: ChallengeRule[] = [];
    for (const rule of items) {
      const paramsJson = JSON.stringify(rule.params);
      const result = insert.run(challengeId, rule.ruleType, paramsJson);
      inserted.push({
        id: Number(result.lastInsertRowid),
        challenge_id: challengeId,
        rule_type: rule.ruleType,
        params: paramsJson,
      });
    }
    return inserted;
  });

  return tx(rules);
}

export function getChallengeRules(challengeId: number): ChallengeRule[] {
  const db = getDb();
  return db
    .prepare('SELECT * FROM challenge_rules WHERE challenge_id = ? ORDER BY id ASC')
    .all(challengeId) as ChallengeRule[];
}

export function getChallengeDetails(challengeId: number): ChallengeDetails | null {
  const db = getDb();
  const challenge = db
    .prepare('SELECT * FROM challenges WHERE id = ?')
    .get(challengeId) as Challenge | undefined;

  if (!challenge) {
    return null;
  }

  const rules = getChallengeRules(challengeId);
  const owner = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(challenge.owner_id) as User | undefined;

  const countRow = db
    .prepare(
      `SELECT COUNT(*) AS count FROM memberships WHERE challenge_id = ? AND status = 'approved'`
    )
    .get(challengeId) as { count: number };

  return {
    challenge,
    rules,
    owner: owner ?? null,
    memberCount: countRow.count,
  };
}

export function listChallengesForUser(userId: number): Challenge[] {
  const db = getDb();
  return db
    .prepare(
      `SELECT DISTINCT c.*
       FROM challenges c
       LEFT JOIN memberships m ON m.challenge_id = c.id AND m.user_id = ?
       WHERE c.owner_id = ? OR m.status IN ('approved', 'pending')
       ORDER BY c.created_at DESC, c.id DESC`
    )
    .all(userId, userId) as Challenge[];
}

export function generateInviteToken(): string {
  return crypto.randomBytes(12).toString('base64url');
}

export function createInviteLink(
  challengeId: number,
  createdByUserId: number,
  options?: { expiresAt?: string | null; maxUses?: number | null }
): InviteLink {
  const db = getDb();
  const token = generateInviteToken();
  const now = new Date().toISOString();
  const expiresAt = options?.expiresAt ?? null;
  const maxUses = options?.maxUses ?? null;

  const result = db
    .prepare(
      `INSERT INTO invite_links (challenge_id, token, created_by, expires_at, max_uses, use_count, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?)`
    )
    .run(challengeId, token, createdByUserId, expiresAt, maxUses, now);

  return {
    id: Number(result.lastInsertRowid),
    challenge_id: challengeId,
    token,
    created_by: createdByUserId,
    expires_at: expiresAt,
    max_uses: maxUses,
    use_count: 0,
    created_at: now,
  };
}

export function lookupInviteToken(token: string): InviteLookupResult {
  const cleanToken = token.trim();
  if (!cleanToken) {
    return { status: 'not_found' };
  }

  const db = getDb();
  const invite = db
    .prepare('SELECT * FROM invite_links WHERE token = ?')
    .get(cleanToken) as InviteLink | undefined;

  if (!invite) {
    return { status: 'not_found' };
  }

  if (invite.expires_at && new Date(invite.expires_at).getTime() <= Date.now()) {
    return { status: 'expired' };
  }

  if (invite.max_uses !== null && invite.use_count >= invite.max_uses) {
    return { status: 'max_uses_reached' };
  }

  const details = getChallengeDetails(invite.challenge_id);
  if (!details) {
    return { status: 'not_found' };
  }

  return {
    status: 'ok',
    invite,
    details,
  };
}
