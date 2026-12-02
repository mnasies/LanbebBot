// Business logic: derive missed days, penalties, and per-pair balances on the fly.
import { dateRange, dateToEAT, evaluableEndDate } from '../date';
import { getDb } from '../db';
import { getById as getChallengeById } from '../models/challenge';
import { listByMembership as listCommitmentsByMembership } from '../models/commitment';
import {
  findByChallengeAndUser,
  findById as findMembershipById,
  listByChallenge,
} from '../models/membership';
import { findById as findUserById } from '../models/user';
import type {
  Challenge,
  MemberBalance,
  Membership,
  User,
  UserChallengeBalances,
} from '../types';

function formatUserDisplayName(user: User): string {
  const base = user.last_name ? `${user.first_name} ${user.last_name}` : user.first_name;
  return user.username ? `${base} (@${user.username})` : base;
}

/**
 * Returns YYYY-MM-DD dates in the evaluable window where the member logged
 * fewer total pages than their daily commitment target.
 */
export function getMissedDays(
  challengeId: number,
  membershipId: number,
  asOfDate: Date = new Date()
): string[] {
  const challenge = getChallengeById(challengeId);
  if (!challenge) {
    throw new Error('Challenge not found.');
  }

  const membership = findMembershipById(membershipId);
  if (!membership || membership.challenge_id !== challengeId || membership.status !== 'approved') {
    throw new Error('Approved membership not found for this challenge.');
  }

  const commitments = listCommitmentsByMembership(membershipId);
  const dailyTarget = commitments.reduce((sum, c) => sum + c.pages_per_day, 0);
  if (dailyTarget <= 0) {
    return [];
  }

  const joinedDateEAT = dateToEAT(membership.joined_at ?? membership.created_at);
  const evalStart =
    challenge.start_date > joinedDateEAT ? challenge.start_date : joinedDateEAT;
  const evalEnd = evaluableEndDate(
    challenge.grace_period_days,
    challenge.end_date,
    asOfDate
  );

  const days = dateRange(evalStart, evalEnd);
  if (days.length === 0) {
    return [];
  }

  const db = getDb();
  const rows = db
    .prepare(
      `SELECT log_date, COALESCE(SUM(pages_read), 0) AS total
       FROM reading_logs
       WHERE membership_id = ? AND log_date >= ? AND log_date <= ?
       GROUP BY log_date`
    )
    .all(membershipId, evalStart, evalEnd) as Array<{ log_date: string; total: number }>;

  const totalsByDate = new Map<string, number>(
    rows.map((r) => [r.log_date, r.total])
  );

  const missed: string[] = [];
  for (const day of days) {
    const logged = totalsByDate.get(day) ?? 0;
    if (logged < dailyTarget) {
      missed.push(day);
    }
  }
  return missed;
}

/**
 * Computes per-pair net penalty balances for a specific user in a challenge.
 */
export function getBalances(
  challengeId: number,
  userId: number,
  asOfDate: Date = new Date()
): UserChallengeBalances | null {
  const challenge = getChallengeById(challengeId);
  if (!challenge) {
    return null;
  }

  const myMembership = findByChallengeAndUser(challengeId, userId);
  if (!myMembership || myMembership.status !== 'approved') {
    return null;
  }

  const myMissedCount = getMissedDays(challengeId, myMembership.id, asOfDate).length;
  const approvedMemberships = listByChallenge(challengeId, 'approved');

  const memberBalances: MemberBalance[] = [];
  let totalOwedByMe = 0;
  let totalOwedToMe = 0;

  for (const otherMembership of approvedMemberships) {
    if (otherMembership.id === myMembership.id) {
      continue;
    }

    const otherUser = findUserById(otherMembership.user_id);
    if (!otherUser) {
      continue;
    }

    const otherMissedCount = getMissedDays(
      challengeId,
      otherMembership.id,
      asOfDate
    ).length;

    const owedToOther = myMissedCount * challenge.penalty_birr;
    const owedFromOther = otherMissedCount * challenge.penalty_birr;
    const net = owedToOther - owedFromOther;

    if (net > 0) {
      totalOwedByMe += net;
    } else if (net < 0) {
      totalOwedToMe += -net;
    }

    memberBalances.push({
      otherMemberId: otherUser.id,
      otherMemberName: formatUserDisplayName(otherUser),
      owedToOther,
      owedFromOther,
      net,
    });
  }

  return {
    challengeId: challenge.id,
    challengeName: challenge.name,
    penaltyBirr: challenge.penalty_birr,
    totalOwedByMe,
    totalOwedToMe,
    memberBalances,
    missedDaysCount: myMissedCount,
  };
}

/**
 * Computes balances for a user across all active or ended challenges they belong to.
 */
export function getUserBalances(
  userId: number,
  asOfDate: Date = new Date()
): UserChallengeBalances[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT c.id
       FROM memberships m
       JOIN challenges c ON c.id = m.challenge_id
       WHERE m.user_id = ? AND m.status = 'approved' AND c.status IN ('active', 'ended')
       ORDER BY c.created_at DESC, c.id DESC`
    )
    .all(userId) as Array<{ id: number }>;

  const balances: UserChallengeBalances[] = [];
  for (const row of rows) {
    const b = getBalances(row.id, userId, asOfDate);
    if (b) {
      balances.push(b);
    }
  }
  return balances;
}

export function getChallengeMembershipPairs(
  challengeId: number
): Array<{ challenge: Challenge; membership: Membership; user: User }> {
  const challenge = getChallengeById(challengeId);
  if (!challenge) return [];

  const memberships = listByChallenge(challengeId, 'approved');
  const out: Array<{ challenge: Challenge; membership: Membership; user: User }> = [];
  for (const membership of memberships) {
    const user = findUserById(membership.user_id);
    if (user) {
      out.push({ challenge, membership, user });
    }
  }
  return out;
}
