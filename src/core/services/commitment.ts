// Business logic: validate commitments against challenge rules and handle join requests.
import { isValidDateString } from '../date';
import { getDb } from '../db';
import { getById as getChallengeById } from '../models/challenge';
import {
  listByMembership,
  replaceForMembership,
  type CommitmentInput,
} from '../models/commitment';
import {
  createOrResetPending,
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
import { getChallengeRules } from './challenge';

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
      membership: Membership;
      commitments: Commitment[];
      validation: CommitmentValidationResult;
    }
  | {
      ok: false;
      error: string;
      reasons: string[];
    };

export interface ReviewJoinResult {
  membership: Membership;
  challenge: Challenge;
  applicant: User | null;
  commitments: Commitment[];
}

function validateRule(
  rule: ChallengeRule,
  totalBooks: number,
  totalPagesPerDay: number
): RuleCheckResult {
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(rule.params) as Record<string, unknown>;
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
    if (!item.bookTitle.trim()) {
      reasons.push(`${label}: book title cannot be empty.`);
    }
    if (!Number.isInteger(item.totalPages) || item.totalPages <= 0) {
      reasons.push(`${label}: total pages must be a positive whole number.`);
    }
    if (!Number.isInteger(item.pagesPerDay) || item.pagesPerDay <= 0) {
      reasons.push(`${label}: pages per day must be a positive whole number.`);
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

/**
 * Validates commitments and creates a pending membership request (plus commitments).
 */
export function submitJoinRequest(
  challengeId: number,
  userId: number,
  commitments: CommitmentInput[],
  inviteToken?: string
): JoinRequestResult {
  const challenge = getChallengeById(challengeId);
  if (!challenge) {
    return { ok: false, error: 'Challenge not found.', reasons: ['Challenge not found.'] };
  }
  if (challenge.status !== 'active') {
    return {
      ok: false,
      error: `This challenge is currently ${challenge.status} and not accepting new members.`,
      reasons: [`Challenge status is ${challenge.status}.`],
    };
  }

  const existing = findByChallengeAndUser(challengeId, userId);
  if (existing?.status === 'approved') {
    return {
      ok: false,
      error: 'You are already an approved member of this challenge.',
      reasons: ['Already a member.'],
    };
  }
  if (existing?.status === 'pending') {
    return {
      ok: false,
      error: 'You already have a pending join request for this challenge.',
      reasons: ['Join request already pending.'],
    };
  }

  const rules = getChallengeRules(challengeId);
  const validation = validateCommitments(rules, commitments);
  if (!validation.valid) {
    return {
      ok: false,
      error: 'Commitment does not meet challenge rules.',
      reasons: validation.reasons,
    };
  }

  const db = getDb();
  const tx = db.transaction((): { membership: Membership; created: Commitment[] } => {
    const membership = createOrResetPending(challengeId, userId);
    const created = replaceForMembership(membership.id, commitments);

    if (inviteToken?.trim()) {
      db.prepare(
        `UPDATE invite_links SET use_count = use_count + 1
         WHERE token = ? AND challenge_id = ?`
      ).run(inviteToken.trim(), challengeId);
    }

    return { membership, created };
  });

  const { membership, created } = tx();
  return {
    ok: true,
    membership,
    commitments: created,
    validation,
  };
}

/**
 * Allows the challenge owner to approve or reject a pending membership request.
 */
export function reviewJoinRequest(
  membershipId: number,
  reviewerUserId: number,
  decision: 'approved' | 'rejected'
): ReviewJoinResult {
  const membership = findMembershipById(membershipId);
  if (!membership) {
    throw new Error('Membership request not found.');
  }

  const challenge = getChallengeById(membership.challenge_id);
  if (!challenge) {
    throw new Error('Challenge not found.');
  }
  if (challenge.owner_id !== reviewerUserId) {
    throw new Error('Only the challenge owner can review join requests.');
  }
  if (membership.status !== 'pending') {
    throw new Error(`This request has already been ${membership.status}.`);
  }

  const updated = updateStatus(membershipId, decision);
  if (!updated) {
    throw new Error('Failed to update membership status.');
  }

  const applicant = findUserById(membership.user_id);
  const commitments = listByMembership(membership.id);

  return {
    membership: updated,
    challenge,
    applicant,
    commitments,
  };
}
