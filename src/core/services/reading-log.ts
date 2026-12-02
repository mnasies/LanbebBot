// Business logic: log/edit reading, check daily targets, and view member progress.
import { isValidDateString, todayEAT } from '../date';
import { getDb } from '../db';
import { getById as getChallengeById } from '../models/challenge';
import {
  listByMembership as listCommitmentsByMembership,
  replaceForMembership,
  type CommitmentInput,
} from '../models/commitment';
import {
  findByChallengeAndUser,
  findById as findMembershipById,
  listByChallenge,
} from '../models/membership';
import {
  getByKey,
  getByMembershipAndDate,
  listByMembership as listLogsByMembership,
  sumPagesByCommitment,
  upsert,
} from '../models/reading-log';
import { findById as findUserById } from '../models/user';
import type {
  Challenge,
  Commitment,
  Membership,
  ReadingLog,
  User,
} from '../types';
import { getChallengeRules } from './challenge';
import { validateCommitments } from './commitment';

export interface LogReadingInput {
  userId: number;
  challengeId: number;
  commitmentId: number;
  logDate: string;
  pagesRead: number;
  note?: string | null;
}

export interface LogReadingResult {
  log: ReadingLog;
  wasUpdate: boolean;
  totalPagesOnDate: number;
  dailyTarget: number;
  targetMet: boolean;
}

export interface ChallengeMembershipItem {
  challenge: Challenge;
  membership: Membership;
}

export interface MemberProgressSummary {
  membership: Membership;
  user: User;
  booksCount: number;
  dailyTarget: number;
  totalPagesLogged: number;
  todayPagesLogged: number;
}

export interface BookProgress {
  commitment: Commitment;
  totalPagesLogged: number;
  percentComplete: number;
}

export interface MemberReadingLogView {
  log: ReadingLog;
  bookTitle: string;
}

export interface MemberReadingDetails {
  challenge: Challenge;
  membership: Membership;
  user: User;
  dailyTarget: number;
  todayPagesLogged: number;
  bookProgress: BookProgress[];
  recentLogs: MemberReadingLogView[];
}

export function listApprovedChallengesForUser(
  userId: number
): ChallengeMembershipItem[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT
        c.id AS c_id, c.owner_id, c.name, c.description, c.penalty_birr,
        c.start_date, c.end_date, c.grace_period_days, c.visibility, c.status, c.created_at AS c_created_at,
        m.id AS m_id, m.challenge_id, m.user_id, m.status AS m_status, m.joined_at, m.created_at AS m_created_at
       FROM memberships m
       JOIN challenges c ON c.id = m.challenge_id
       WHERE m.user_id = ? AND m.status = 'approved' AND c.status = 'active'
       ORDER BY c.created_at DESC, c.id DESC`
    )
    .all(userId) as Array<Record<string, unknown>>;

  return rows.map((row) => ({
    challenge: {
      id: row['c_id'] as number,
      owner_id: row['owner_id'] as number,
      name: row['name'] as string,
      description: (row['description'] as string | null) ?? null,
      penalty_birr: row['penalty_birr'] as number,
      start_date: row['start_date'] as string,
      end_date: (row['end_date'] as string | null) ?? null,
      grace_period_days: row['grace_period_days'] as number,
      visibility: row['visibility'] as Challenge['visibility'],
      status: row['status'] as Challenge['status'],
      created_at: row['c_created_at'] as string,
    },
    membership: {
      id: row['m_id'] as number,
      challenge_id: row['challenge_id'] as number,
      user_id: row['user_id'] as number,
      status: row['m_status'] as Membership['status'],
      joined_at: (row['joined_at'] as string | null) ?? null,
      created_at: row['m_created_at'] as string,
    },
  }));
}

export function logReading(input: LogReadingInput): LogReadingResult {
  const challenge = getChallengeById(input.challengeId);
  if (!challenge) {
    throw new Error('Challenge not found.');
  }
  if (challenge.status !== 'active') {
    throw new Error(`Cannot log reading for a ${challenge.status} challenge.`);
  }

  const membership = findByChallengeAndUser(input.challengeId, input.userId);
  if (!membership || membership.status !== 'approved') {
    throw new Error('You must be an approved member of this challenge to log reading.');
  }

  if (!isValidDateString(input.logDate)) {
    throw new Error('Log date must be a valid YYYY-MM-DD date.');
  }
  const today = todayEAT();
  if (input.logDate > today) {
    throw new Error(`Cannot log reading for a future date (${input.logDate}). Today in EAT is ${today}.`);
  }
  if (input.logDate < challenge.start_date) {
    throw new Error(`Cannot log reading before the challenge start date (${challenge.start_date}).`);
  }
  if (challenge.end_date && input.logDate > challenge.end_date) {
    throw new Error(`Cannot log reading after the challenge end date (${challenge.end_date}).`);
  }

  if (!Number.isInteger(input.pagesRead) || input.pagesRead < 0) {
    throw new Error('Pages read must be a non-negative whole number.');
  }

  const commitments = listCommitmentsByMembership(membership.id);
  const commitment = commitments.find((c) => c.id === input.commitmentId);
  if (!commitment) {
    throw new Error('Selected book commitment does not belong to your membership.');
  }

  const existing = getByKey(membership.id, input.commitmentId, input.logDate);
  const log = upsert({
    membershipId: membership.id,
    commitmentId: input.commitmentId,
    logDate: input.logDate,
    pagesRead: input.pagesRead,
    note: input.note,
  });

  const logsOnDate = getByMembershipAndDate(membership.id, input.logDate);
  const totalPagesOnDate = logsOnDate.reduce((sum, item) => sum + item.pages_read, 0);
  const dailyTarget = commitments.reduce((sum, item) => sum + item.pages_per_day, 0);

  return {
    log,
    wasUpdate: existing !== null,
    totalPagesOnDate,
    dailyTarget,
    targetMet: totalPagesOnDate >= dailyTarget,
  };
}

export function setInitialCommitmentsForApprovedMember(
  challengeId: number,
  userId: number,
  items: CommitmentInput[]
): { ok: true; commitments: Commitment[] } | { ok: false; reasons: string[] } {
  const membership = findByChallengeAndUser(challengeId, userId);
  if (!membership || membership.status !== 'approved') {
    return { ok: false, reasons: ['You are not an approved member of this challenge.'] };
  }
  const existing = listCommitmentsByMembership(membership.id);
  if (existing.length > 0) {
    return { ok: false, reasons: ['Commitments are already set for this challenge.'] };
  }

  const rules = getChallengeRules(challengeId);
  const validation = validateCommitments(rules, items);
  if (!validation.valid) {
    return { ok: false, reasons: validation.reasons };
  }

  const created = replaceForMembership(membership.id, items);
  return { ok: true, commitments: created };
}

export function listChallengeMembersProgress(
  challengeId: number
): MemberProgressSummary[] {
  const memberships = listByChallenge(challengeId, 'approved');
  const today = todayEAT();
  const result: MemberProgressSummary[] = [];

  for (const membership of memberships) {
    const user = findUserById(membership.user_id);
    if (!user) continue;

    const commitments = listCommitmentsByMembership(membership.id);
    const dailyTarget = commitments.reduce((sum, c) => sum + c.pages_per_day, 0);
    const totalPagesLogged = commitments.reduce(
      (sum, c) => sum + sumPagesByCommitment(c.id),
      0
    );
    const todayPagesLogged = getByMembershipAndDate(membership.id, today).reduce(
      (sum, l) => sum + l.pages_read,
      0
    );

    result.push({
      membership,
      user,
      booksCount: commitments.length,
      dailyTarget,
      totalPagesLogged,
      todayPagesLogged,
    });
  }

  return result;
}

export function getMemberReadingDetails(
  challengeId: number,
  membershipId: number,
  logLimit = 15
): MemberReadingDetails | null {
  const challenge = getChallengeById(challengeId);
  if (!challenge) return null;

  const membership = findMembershipById(membershipId);
  if (!membership || membership.challenge_id !== challengeId || membership.status !== 'approved') {
    return null;
  }

  const user = findUserById(membership.user_id);
  if (!user) return null;

  const commitments = listCommitmentsByMembership(membership.id);
  const bookTitleById = new Map<number, string>(
    commitments.map((c) => [c.id, c.book_title])
  );
  const dailyTarget = commitments.reduce((sum, c) => sum + c.pages_per_day, 0);

  const today = todayEAT();
  const todayPagesLogged = getByMembershipAndDate(membership.id, today).reduce(
    (sum, l) => sum + l.pages_read,
    0
  );

  const bookProgress: BookProgress[] = commitments.map((commitment) => {
    const totalPagesLogged = sumPagesByCommitment(commitment.id);
    const percentComplete = Math.min(
      100,
      Math.round((totalPagesLogged / commitment.total_pages) * 100)
    );
    return {
      commitment,
      totalPagesLogged,
      percentComplete,
    };
  });

  const logs = listLogsByMembership(membership.id, logLimit);
  const recentLogs: MemberReadingLogView[] = logs.map((log) => ({
    log,
    bookTitle: bookTitleById.get(log.commitment_id) ?? 'Book',
  }));

  return {
    challenge,
    membership,
    user,
    dailyTarget,
    todayPagesLogged,
    bookProgress,
    recentLogs,
  };
}
