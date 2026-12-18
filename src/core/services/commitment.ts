// Business logic: validate commitments against challenge rules and handle join requests.
import { isValidDateString, todayEAT } from '../date';
import type { DbClient, DbStatementSpec } from '../db';
import { getById as getChallengeById } from '../models/challenge';
import {
  insertCommitments,
  listByMembership,
  type CommitmentInput,
} from '../models/commitment';
import {
  findByChallengeAndUser,
  findById as findMembershipById,
  updateStatus,
} from '../models/membership';
import { findById as findUserById } from '../models/user';
import type {
  Challenge,
  ChallengeRule,
  Commitment,
  Membership,
  MinBooksParams,
  MinPagesPerDayParams,
  User,
} from '../types';
import { getChallengeRules, lookupInviteToken } from './challenge';
import { canEnroll, canReviewRequests } from './challenge-management';

export interface RuleCheckResult {
  ruleType: string;
  passed: boolean;
  message: string;
}

export interface CommitmentValidationResult {
  valid: boolean;
  reasons: string[];
  checks: RuleCheckResult[];
  totalBooks: number;
  totalPagesPerDay: number;
}

export type JoinRequestResult =
  | {
      ok: true;
      challenge: Challenge;
      membership: Membership;
      commitments: Commitment[];
      validation: CommitmentValidationResult;
    }
  | {
      ok: false;
      code: 'not_found' | 'closed' | 'already_member' | 'already_pending'
        | 'invalid_commitment' | 'invalid_invite' | 'expired_invite' | 'exhausted_invite';
      error: string;
      reasons: string[];
    };

export interface ReviewJoinResult {
  membership: Membership;
  challenge: Challenge;
  applicant: User | null;
  commitments: Commitment[];
}

export class JoinReviewError extends Error {
  constructor(readonly code: 'not_found' | 'forbidden' | 'not_pending' | 'closed', message: string) {
    super(message);
  }
}

function validateRule(
  rule: ChallengeRule,
  totalBooks: number,
  totalPagesPerDay: number
): RuleCheckResult {
  let parsed: Record<string, unknown> = {};
  try {
    parsed = (JSON.parse(rule.params) ?? {}) as Record<string, unknown>;
  } catch {
    return {
      ruleType: rule.rule_type,
      passed: false,
      message: `Invalid rule configuration for "${rule.rule_type}".`,
    };
  }

  switch (rule.rule_type) {
    case 'min_books': {
      const count = Number((parsed as unknown as MinBooksParams).count);
      const passed = Number.isFinite(count) && totalBooks >= count;
      return {
        ruleType: rule.rule_type,
        passed,
        message: passed
          ? `Minimum books (${count}): OK (${totalBooks})`
          : `Minimum books rule: requires at least ${count} book(s), you have ${totalBooks}.`,
      };
    }

    case 'min_pages_per_day': {
      const pages = Number((parsed as unknown as MinPagesPerDayParams).pages);
      const passed = Number.isFinite(pages) && totalPagesPerDay >= pages;
      return {
        ruleType: rule.rule_type,
        passed,
        message: passed
          ? `Minimum pages/day (${pages}): OK (${totalPagesPerDay})`
          : `Minimum pages/day rule: requires at least ${pages} pages/day total, you committed ${totalPagesPerDay} pages/day.`,
      };
    }

    default:
      return {
        ruleType: rule.rule_type,
        passed: true,
        message: `Rule "${rule.rule_type}": OK`,
      };
  }
}

/**
 * Validates a list of book commitments against item constraints and challenge rules.
 */
export function validateCommitments(
  rules: ChallengeRule[],
  commitments: CommitmentInput[]
): CommitmentValidationResult {
  const reasons: string[] = [];
  const checks: RuleCheckResult[] = [];

  if (commitments.length === 0) {
    reasons.push('You must commit to at least 1 book.');
  }

  commitments.forEach((item, index) => {
    const label = `Book #${index + 1}`;
    if (item.bookTitle.trim().length < 1 || item.bookTitle.trim().length > 150) {
      reasons.push(`${label}: book title must be 1–150 characters.`);
    }
    if ((item.bookAuthor?.trim().length ?? 0) > 100) {
      reasons.push(`${label}: author must be at most 100 characters.`);
    }
    if (!Number.isInteger(item.totalPages) || item.totalPages < 1 || item.totalPages > 50_000) {
      reasons.push(`${label}: total pages must be a whole number from 1 to 50,000.`);
    }
    if (!Number.isInteger(item.pagesPerDay) || item.pagesPerDay < 1 || item.pagesPerDay > 10_000) {
      reasons.push(`${label}: pages per day must be a whole number from 1 to 10,000.`);
    }
    if (item.targetEndDate && !isValidDateString(item.targetEndDate)) {
      reasons.push(`${label}: target end date must be a valid YYYY-MM-DD date.`);
    }
  });

  const totalBooks = commitments.length;
  const totalPagesPerDay = commitments.reduce(
    (sum, item) => sum + (Number.isInteger(item.pagesPerDay) ? item.pagesPerDay : 0),
    0
  );

  for (const rule of rules) {
    const check = validateRule(rule, totalBooks, totalPagesPerDay);
    checks.push(check);
    if (!check.passed) {
      reasons.push(check.message);
    }
  }

  return {
    valid: reasons.length === 0,
    reasons,
    checks,
    totalBooks,
    totalPagesPerDay,
  };
}

function joinFailure(
  code: Extract<JoinRequestResult, { ok: false }>['code'], error: string, reasons = [error]
): JoinRequestResult {
  return { ok: false, code, error, reasons };
}

function existingRequest(membership: Membership | null): JoinRequestResult | null {
  if (membership?.status === 'approved') {
    return joinFailure('already_member', 'You are already an approved member of this challenge.');
  }
  if (membership?.status === 'pending') {
    return joinFailure('already_pending', 'You already have a pending join request for this challenge.');
  }
  return null;
}

async function checkInvite(
  db: DbClient, challenge: Challenge, token: string | null
): Promise<JoinRequestResult | null> {
  if (!token && challenge.visibility === 'public') return null;
  if (!token) return joinFailure('invalid_invite', 'A valid invite is required to join this challenge.');
  const result = await lookupInviteToken(db, token);
  if (result.status === 'expired') return joinFailure('expired_invite', 'This invite link has expired.');
  if (result.status === 'max_uses_reached') return joinFailure('exhausted_invite', 'This invite link has reached its maximum number of uses.');
  if (result.status !== 'ok' || result.invite.challenge_id !== challenge.id) {
    return joinFailure('invalid_invite', 'This invite link is invalid for this challenge.');
  }
  return null;
}

/**
 * Validates commitments and creates a pending membership request (plus commitments).
 */
export async function submitJoinRequest(
  db: DbClient,
  challengeId: number,
  userId: number,
  commitments: CommitmentInput[],
  inviteToken?: string
): Promise<JoinRequestResult> {
  const challenge = await getChallengeById(db, challengeId);
  if (!challenge) return joinFailure('not_found', 'Challenge not found.');

  const existing = existingRequest(await findByChallengeAndUser(db, challengeId, userId));
  if (existing) return existing;
  const token = inviteToken?.trim() || null;
  const inviteFailure = await checkInvite(db, challenge, token);
  if (inviteFailure) return inviteFailure;
  const date = todayEAT();
  if (!canEnroll(challenge, date)) {
    return joinFailure('closed', 'This challenge is not accepting new applications.');
  }

  const rules = await getChallengeRules(db, challengeId);
  const validation = validateCommitments(rules, commitments);
  if (!validation.valid) {
    return joinFailure('invalid_commitment', 'Commitment does not meet challenge rules.', validation.reasons);
  }

  const now = new Date().toISOString();
  // A successful write enables the following statement via changes(). The whole batch
  // commits one request, its books and its invite use, or leaves the previous state intact.
  const statements: DbStatementSpec[] = [
    {
      sql: `INSERT INTO memberships (challenge_id, user_id, status, joined_at, created_at)
        SELECT c.id, ?, 'pending', NULL, ? FROM challenges c
        WHERE c.id = ? AND c.status = 'active' AND c.archived_on IS NULL AND c.enrollment_open = 1
          AND (c.end_date IS NULL OR c.end_date >= ?) AND (
          (? IS NULL AND c.visibility = 'public') OR EXISTS (
            SELECT 1 FROM invite_links i WHERE i.challenge_id = c.id AND i.token = ?
              AND i.revoked_at IS NULL
              AND (i.expires_at IS NULL OR julianday(i.expires_at) > julianday(?))
              AND (i.max_uses IS NULL OR i.use_count < i.max_uses)
          )
        )
        ON CONFLICT(challenge_id, user_id) DO UPDATE SET
          status = 'pending', joined_at = NULL, left_on = NULL, created_at = excluded.created_at
        WHERE memberships.status IN ('rejected', 'left')`,
      params: [userId, now, challengeId, date, token, token, now],
    },
  ];
  if (token) {
    statements.push({
      sql: `UPDATE invite_links SET use_count = use_count + 1
            WHERE token = ? AND challenge_id = ? AND changes() = 1`,
      params: [token, challengeId],
    });
  }
  statements.push(insertCommitments(commitments, 'm.challenge_id = ? AND m.user_id = ? AND changes() = 1', [
    challengeId, userId,
  ]));
  // Keep books from previous applications and memberships in reading history.
  statements.push({
    sql: `UPDATE commitments AS prior SET retired_on = COALESCE(retired_on, ?)
      WHERE changes() = ?
        AND prior.membership_id = (SELECT id FROM memberships WHERE challenge_id = ? AND user_id = ?)
        AND prior.id NOT IN (
          SELECT id FROM commitments WHERE membership_id = prior.membership_id ORDER BY id DESC LIMIT ?
        )`,
    params: [date, commitments.length, challengeId, userId, commitments.length],
  });
  const [request] = await db.batch(statements);
  const membership = await findByChallengeAndUser(db, challengeId, userId);
  if (!request?.changes || !membership) {
    return existingRequest(membership) ?? await checkInvite(db, challenge, token)
      ?? joinFailure('closed', 'This challenge is no longer accepting the request.');
  }
  const created = await listByMembership(db, membership.id);

  return {
    ok: true,
    challenge,
    membership,
    commitments: created,
    validation,
  };
}

/**
 * Allows the challenge owner to approve or reject a pending membership request.
 */
export async function reviewJoinRequest(
  db: DbClient,
  membershipId: number,
  reviewerUserId: number,
  decision: 'approved' | 'rejected',
  expectedChallengeId?: number
): Promise<ReviewJoinResult> {
  const membership = await findMembershipById(db, membershipId);
  if (!membership || (expectedChallengeId !== undefined && membership.challenge_id !== expectedChallengeId)) {
    throw new JoinReviewError('not_found', 'Membership request not found.');
  }

  const challenge = await getChallengeById(db, membership.challenge_id);
  if (!challenge) {
    throw new JoinReviewError('not_found', 'Challenge not found.');
  }
  if (challenge.owner_id !== reviewerUserId) {
    throw new JoinReviewError('forbidden', 'Only the challenge owner can review join requests.');
  }
  if (membership.status !== 'pending') {
    throw new JoinReviewError('not_pending', `This request has already been ${membership.status}.`);
  }

  const date = todayEAT();
  if (!canReviewRequests(challenge, date)) {
    throw new JoinReviewError('closed', 'Pending requests can be reviewed while the challenge is active.');
  }
  const updated = await updateStatus(db, membershipId, decision, 'pending', date);
  if (!updated) {
    const current = await getChallengeById(db, challenge.id);
    if (current && !canReviewRequests(current, date)) {
      throw new JoinReviewError('closed', 'Pending requests can be reviewed while the challenge is active.');
    }
    throw new JoinReviewError('not_pending', 'This request was already reviewed.');
  }

  const [applicant, commitments] = await Promise.all([
    findUserById(db, membership.user_id),
    listByMembership(db, membership.id),
  ]);

  return {
    membership: updated,
    challenge,
    applicant,
    commitments,
  };
}
