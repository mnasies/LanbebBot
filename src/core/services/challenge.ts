// Business logic: challenge creation, rules, invite tokens.
import { isValidDateString, todayEAT } from '../date';
import type { DbClient, DbStatementSpec } from '../db';
import { countPublic, listPublic } from '../models/challenge';
import { ChallengeManagementError } from './challenge-management';
import type {
  Challenge,
  ChallengeRule,
  ChallengeVisibility,
  InviteLink,
  MembershipStatus,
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
  finalizedDays?: boolean;
}

export interface RuleInput {
  ruleType: RuleType;
  params: Record<string, unknown>;
}

export function minimumRules(minBooks?: number, minPages?: number): RuleInput[] {
  const rules: RuleInput[] = [];
  if (minBooks !== undefined) rules.push({ ruleType: 'min_books', params: { count: minBooks } });
  if (minPages !== undefined) rules.push({ ruleType: 'min_pages_per_day', params: { pages: minPages } });
  return rules;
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
 * Creates a challenge and auto-approves the owner as a member atomically.
 */
export async function createChallenge(
  db: DbClient,
  input: CreateChallengeInput,
  rules: RuleInput[] = [],
): Promise<Challenge> {
  const name = input.name.trim();
  if (!name) {
    throw new Error('Challenge name cannot be empty.');
  }
  if (!Number.isInteger(input.penaltyBirr) || input.penaltyBirr < 0) {
    throw new Error('Penalty must be a non-negative integer (birr).');
  }
  if (!isValidDateString(input.startDate)) {
    throw new Error('Start date must be a valid YYYY-MM-DD date.');
  }
  if (input.endDate && (!isValidDateString(input.endDate) || input.endDate < input.startDate)) {
    throw new Error('End date must be valid and on or after the start date.');
  }

  const gracePeriodDays = input.gracePeriodDays ?? 0;
  if (!Number.isInteger(gracePeriodDays) || gracePeriodDays < 0) {
    throw new Error('Grace period must be a non-negative integer.');
  }

  const visibility: ChallengeVisibility = input.visibility ?? 'private';
  const description = input.description?.trim() || null;
  const endDate = input.endDate ?? null;
  const now = new Date().toISOString();
  const policyStart = todayEAT(new Date(now));

  const results = await db.batch([
    {
      sql: `INSERT INTO challenges (
        owner_id, name, description, penalty_birr,
        start_date, end_date, grace_period_days, visibility, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
      params: [
        input.ownerId,
        name,
        description,
        input.penaltyBirr,
        input.startDate,
        endDate,
        gracePeriodDays,
        visibility,
        now,
      ],
    },
    {
      sql: `INSERT INTO memberships (challenge_id, user_id, status, joined_at, created_at)
            VALUES (last_insert_rowid(), ?, 'approved', ?, ?)`,
      params: [input.ownerId, now, now],
    },
    // The new challenge remains the most recent challenge throughout this batch.
    ...rules.map((rule) => ({
      sql: 'INSERT INTO challenge_rules (challenge_id, rule_type, params) VALUES ((SELECT MAX(id) FROM challenges), ?, ?)',
      params: [rule.ruleType, JSON.stringify(rule.params)],
    })),
    ...(input.finalizedDays ? [{
      sql: 'INSERT INTO reading_day_policy(challenge_id, first_date, next_date) SELECT MAX(id), ?, ? FROM challenges',
      params: [policyStart, policyStart],
    }] : []),
  ]);

  const challengeId = Number(results[0]?.lastRowId ?? 0);

  return {
    id: challengeId,
    owner_id: input.ownerId,
    name,
    description,
    penalty_birr: input.penaltyBirr,
    start_date: input.startDate,
    end_date: endDate,
    grace_period_days: gracePeriodDays,
    visibility,
    status: 'active',
    enrollment_open: 1, archived_on: null, manage_version: 0,
    created_at: now,
  };
}

export async function getChallengeRules(
  db: DbClient,
  challengeId: number
): Promise<ChallengeRule[]> {
  return db.all<ChallengeRule>(
    'SELECT * FROM challenge_rules WHERE challenge_id = ? ORDER BY id ASC',
    [challengeId]
  );
}

/**
 * Attaches one or more rules to a challenge.
 */
export async function addRules(
  db: DbClient,
  challengeId: number,
  rules: RuleInput[]
): Promise<ChallengeRule[]> {
  if (rules.length === 0) {
    return [];
  }

  const statements: DbStatementSpec[] = rules.map((rule) => ({
    sql: 'INSERT INTO challenge_rules (challenge_id, rule_type, params) VALUES (?, ?, ?)',
    params: [challengeId, rule.ruleType, JSON.stringify(rule.params)],
  }));

  await db.batch(statements);
  return getChallengeRules(db, challengeId);
}

export async function getChallengeDetails(
  db: DbClient,
  challengeId: number
): Promise<ChallengeDetails | null> {
  const challenge = await db.get<Challenge>(
    'SELECT * FROM challenges WHERE id = ?',
    [challengeId]
  );

  if (!challenge) {
    return null;
  }

  const [rules, owner, countRow] = await Promise.all([
    getChallengeRules(db, challengeId),
    db.get<User>('SELECT * FROM users WHERE id = ?', [challenge.owner_id]),
    db.get<{ count: number }>(
      `SELECT COUNT(*) AS count FROM memberships WHERE challenge_id = ? AND status = 'approved'`,
      [challengeId]
    ),
  ]);

  return {
    challenge,
    rules,
    owner: owner ?? null,
    memberCount: Number(countRow?.count ?? 0),
  };
}

export async function listChallengesForUser(
  db: DbClient,
  userId: number,
  includeDeclined = false,
): Promise<Array<Challenge & { membership_status: MembershipStatus | null }>> {
  return db.all(
    `SELECT c.*, m.status AS membership_status
     FROM challenges c
     LEFT JOIN memberships m ON m.challenge_id = c.id AND m.user_id = ?
     WHERE c.owner_id = ? OR m.status IN ('approved', 'pending') OR (? AND m.status = 'rejected')
     ORDER BY c.created_at DESC, c.id DESC`,
    [userId, userId, Number(includeDeclined)]
  );
}

export async function getPublicChallengePage(db: DbClient, requestedPage: number) {
  const pageSize = 5;
  const totalPages = Math.max(1, Math.ceil(await countPublic(db) / pageSize));
  const page = Math.max(0, Math.min(requestedPage, totalPages - 1));
  const challenges = await listPublic(db, pageSize, page * pageSize);
  return { challenges, page, totalPages };
}

export function generateInviteToken(): string {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export async function createInviteLink(
  db: DbClient,
  challengeId: number,
  createdByUserId: number,
  options?: { expiresAt?: string | null; maxUses?: number | null }
): Promise<InviteLink> {
  const token = generateInviteToken();
  const now = new Date().toISOString();
  const expiresAt = options?.expiresAt ?? null;
  const maxUses = options?.maxUses ?? null;

  const result = await db.run(
    `INSERT INTO invite_links (challenge_id, token, created_by, expires_at, max_uses, use_count, created_at)
     SELECT id, ?, ?, ?, ?, 0, ? FROM challenges
     WHERE id = ? AND owner_id = ? AND status = 'active' AND archived_on IS NULL AND enrollment_open = 1
       AND (end_date IS NULL OR end_date >= ?)`,
    [token, createdByUserId, expiresAt, maxUses, now, challengeId, createdByUserId, todayEAT()]
  );
  if (result.changes !== 1) throw new ChallengeManagementError('closed', 'This challenge is no longer accepting invitations.');

  return {
    id: Number(result.lastRowId),
    challenge_id: challengeId,
    token,
    created_by: createdByUserId,
    expires_at: expiresAt,
    max_uses: maxUses,
    use_count: 0,
    created_at: now,
  };
}

export async function lookupInviteToken(
  db: DbClient,
  token: string
): Promise<InviteLookupResult> {
  const cleanToken = token.trim();
  if (!cleanToken) {
    return { status: 'not_found' };
  }

  const invite = await db.get<InviteLink>(
    'SELECT * FROM invite_links WHERE token = ? AND revoked_at IS NULL',
    [cleanToken]
  );

  if (!invite) {
    return { status: 'not_found' };
  }

  if (invite.expires_at && new Date(invite.expires_at).getTime() <= Date.now()) {
    return { status: 'expired' };
  }

  if (invite.max_uses !== null && invite.use_count >= invite.max_uses) {
    return { status: 'max_uses_reached' };
  }

  const details = await getChallengeDetails(db, invite.challenge_id);
  if (!details) {
    return { status: 'not_found' };
  }

  return {
    status: 'ok',
    invite,
    details,
  };
}
