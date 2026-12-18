// Business logic: derive missed days, penalties, and per-pair balances on the fly.
import { addDays, dateRange, dateToEAT, evaluableEndDate } from '../date';
import type { DbClient } from '../db';
import { getById as getChallengeById } from '../models/challenge';
import { commitmentTarget } from './reading-target';
import { listByMembership as listCommitmentsByMembership } from '../models/commitment';
import {
  findByChallengeAndUser,
  findById as findMembershipById,
  listByChallenge,
} from '../models/membership';
import { findById as findUserById } from '../models/user';
import { getReadingDayPolicy, lastClosedReadingDate, listFinalizedReadingDays, type FinalizedReadingDay } from './reading-days';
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
export async function getMissedDays(
  db: DbClient,
  challengeId: number,
  membershipId: number,
  asOfDate: Date = new Date()
): Promise<string[]> {
  const policy = await getReadingDayPolicy(db, challengeId);
  const legacy = await legacyMissedDays(db, challengeId, membershipId, asOfDate, policy?.firstDate);
  if (!policy) return legacy;
  const challenge = await getChallengeById(db, challengeId);
  if (!challenge) return legacy;
  const finalized = await listFinalizedReadingDays(db, challengeId, lastClosedReadingDate(challenge.grace_period_days, asOfDate), membershipId);
  return [...legacy, ...finalized.filter((item) => item.outcome !== 'met').map((item) => item.date)].sort();
}

async function legacyMissedDays(
  db: DbClient, challengeId: number, membershipId: number, asOfDate: Date, policyStart?: string,
): Promise<string[]> {
  const [challenge, membership] = await Promise.all([
    getChallengeById(db, challengeId),
    findMembershipById(db, membershipId),
  ]);

  if (!challenge) {
    throw new Error('Challenge not found.');
  }
  if (!membership || membership.challenge_id !== challengeId || membership.status !== 'approved') {
    throw new Error('Approved membership not found for this challenge.');
  }

  const commitments = await listCommitmentsByMembership(db, membershipId, true);
  const dailyTarget = commitments.reduce((sum, c) => sum + c.pages_per_day, 0);
  if (dailyTarget <= 0) {
    return [];
  }

  const joinedDateEAT = dateToEAT(membership.joined_at ?? membership.created_at);
  const evalStart =
    challenge.start_date > joinedDateEAT ? challenge.start_date : joinedDateEAT;
  const legacyEnd = evaluableEndDate(
    challenge.grace_period_days,
    challenge.end_date,
    asOfDate
  );
  const evalEnd = policyStart && legacyEnd >= policyStart ? addDays(policyStart, -1) : legacyEnd;

  const days = dateRange(evalStart, evalEnd);
  if (days.length === 0) {
    return [];
  }

  const [rows, changes] = await Promise.all([
    db.all<{ log_date: string; commitment_id: number; pages_read: number }>(
      `SELECT log_date, commitment_id, pages_read FROM reading_logs
       WHERE membership_id = ? AND log_date <= ? ORDER BY log_date, id`, [membershipId, evalEnd],
    ),
    db.all<{ effective_date: string; action: string }>(
      `SELECT effective_date, action FROM challenge_lifecycle
       WHERE challenge_id = ? AND effective_date <= ? AND action IN ('pause', 'resume')
       ORDER BY effective_date, id`, [challengeId, evalEnd],
    ),
  ]);

  const totalsByDate = new Map<string, number>();
  for (const row of rows) totalsByDate.set(row.log_date, (totalsByDate.get(row.log_date) ?? 0) + row.pages_read);
  const earlier = new Map<number, number>();
  const missed: string[] = [];
  let logIndex = 0;
  let index = 0;
  let paused = false;
  for (const day of days) {
    for (let row = rows[logIndex]; row && row.log_date < day; row = rows[++logIndex]) {
      earlier.set(row.commitment_id, (earlier.get(row.commitment_id) ?? 0) + row.pages_read);
    }
    for (let change = changes[index]; change && change.effective_date <= day; change = changes[++index]) {
      paused = change.action === 'pause';
    }
    if (paused) continue;
    const target = commitments.reduce((sum, book) => sum + commitmentTarget(
      book, earlier.get(book.id) ?? 0, day, challenge.penalty_birr,
    ), 0);
    if ((totalsByDate.get(day) ?? 0) < target) missed.push(day);
  }
  return missed;
}

/**
 * Computes per-pair net penalty balances for a specific user in a challenge.
 */
export async function getBalances(
  db: DbClient,
  challengeId: number,
  userId: number,
  asOfDate: Date = new Date()
): Promise<UserChallengeBalances | null> {
  const [challenge, myMembership, policy] = await Promise.all([
    getChallengeById(db, challengeId),
    findByChallengeAndUser(db, challengeId, userId),
    getReadingDayPolicy(db, challengeId),
  ]);

  if (!challenge || !myMembership) return null;
  const memberships = policy ? await db.all<Membership>(
    `SELECT m.* FROM memberships m WHERE m.challenge_id = ? AND (m.status = 'approved'
        OR EXISTS (SELECT 1 FROM membership_periods p WHERE p.membership_id = m.id))
     ORDER BY m.id`, [challengeId],
  ) : await listByChallenge(db, challengeId, 'approved');
  if (!memberships.some((member) => member.id === myMembership.id)) return null;

  const through = lastClosedReadingDate(challenge.grace_period_days, asOfDate);
  const [myMissedDays, finalized] = await Promise.all([
    myMembership.status === 'approved' ? legacyMissedDays(db, challengeId, myMembership.id, asOfDate, policy?.firstDate) : [],
    policy ? listFinalizedReadingDays(db, challengeId, through) : [],
  ]);
  const byMember = new Map<number, Map<string, FinalizedReadingDay>>();
  for (const result of finalized) {
    const days = byMember.get(result.membershipId) ?? new Map<string, FinalizedReadingDay>();
    days.set(result.date, result);
    byMember.set(result.membershipId, days);
  }
  const myDays = byMember.get(myMembership.id);
  const myMissedCount = myMissedDays.length + (myDays ? [...myDays.values()].filter((day) => day.outcome !== 'met').length : 0);

  const memberBalances: MemberBalance[] = [];
  let totalOwedByMe = 0;
  let totalOwedToMe = 0;

  for (const otherMembership of memberships) {
    if (otherMembership.id === myMembership.id) {
      continue;
    }

    const [otherUser, otherMissedDays] = await Promise.all([
      findUserById(db, otherMembership.user_id),
      otherMembership.status === 'approved' ? legacyMissedDays(db, challengeId, otherMembership.id, asOfDate, policy?.firstDate) : [],
    ]);
    if (!otherUser) {
      continue;
    }

    let owedToOther = myMissedDays.length * challenge.penalty_birr;
    let owedFromOther = otherMissedDays.length * challenge.penalty_birr;
    const otherDays = byMember.get(otherMembership.id);
    if (myDays && otherDays) {
      for (const [date, mine] of myDays) {
        const other = otherDays.get(date);
        if (!other) continue;
        if (mine.outcome !== 'met') owedToOther += mine.penaltyBirr;
        if (other.outcome !== 'met') owedFromOther += other.penaltyBirr;
      }
    }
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
export async function getUserBalances(
  db: DbClient,
  userId: number,
  asOfDate: Date = new Date()
): Promise<UserChallengeBalances[]> {
  const rows = await db.all<{ id: number }>(
    `SELECT c.id
     FROM memberships m
     JOIN challenges c ON c.id = m.challenge_id
     WHERE m.user_id = ? AND (m.status = 'approved' OR EXISTS (
         SELECT 1 FROM membership_periods p JOIN reading_day_policy policy ON policy.challenge_id = c.id
         WHERE p.membership_id = m.id
       ))
     ORDER BY c.created_at DESC, c.id DESC`,
    [userId]
  );

  const balances = await Promise.all(
    rows.map((row) => getBalances(db, row.id, userId, asOfDate))
  );
  return balances.filter((b): b is UserChallengeBalances => b !== null);
}

export function summarizeBalances(balances: UserChallengeBalances[]) {
  const totalOwedByMe = balances.reduce((sum, item) => sum + item.totalOwedByMe, 0);
  const totalOwedToMe = balances.reduce((sum, item) => sum + item.totalOwedToMe, 0);
  return { totalOwedByMe, totalOwedToMe, netOverall: totalOwedToMe - totalOwedByMe };
}

export async function getChallengeMembershipPairs(
  db: DbClient,
  challengeId: number
): Promise<Array<{ challenge: Challenge; membership: Membership; user: User }>> {
  const challenge = await getChallengeById(db, challengeId);
  if (!challenge) return [];

  const memberships = await listByChallenge(db, challengeId, 'approved');
  const out: Array<{ challenge: Challenge; membership: Membership; user: User }> = [];
  for (const membership of memberships) {
    const user = await findUserById(db, membership.user_id);
    if (user) {
      out.push({ challenge, membership, user });
    }
  }
  return out;
}
