// Business logic: log/edit reading, check daily targets, and view member progress.
import { addDays, dateToEAT, isValidDateString, todayEAT } from '../date';
import type { DbClient } from '../db';
import { getById as getChallengeById } from '../models/challenge';
import {
  listByMembership as listCommitmentsByMembership,
  insertInitialCommitments,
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
import { commitmentApplies, commitmentTarget, dailyReadingTarget } from './reading-target';
import { getChallengeRules } from './challenge';
import { canReviewRequests } from './challenge-management';
import { validateCommitments } from './commitment';
import { getReadingDayPolicy, readingDeadline } from './reading-days';

export interface LogReadingInput {
  userId: number;
  challengeId: number;
  commitmentId: number;
  logDate: string;
  pagesRead: number;
  note?: string | null;
  preserveNote?: boolean;
}

export interface LogReadingResult {
  log: ReadingLog;
  wasUpdate: boolean;
  totalPagesOnDate: number;
  dailyTarget: number;
  targetMet: boolean;
}

export class ReadingLogError extends Error {
  constructor(readonly code: 'not_found' | 'closed' | 'invalid_field', message: string) {
    super(message);
  }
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
  activeBooks: BookProgress[];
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

export async function listApprovedChallengesForUser(
  db: DbClient,
  userId: number
): Promise<ChallengeMembershipItem[]> {
  const rows = await db.all<Record<string, unknown>>(
    `SELECT
      c.id AS c_id, c.owner_id, c.name, c.description, c.penalty_birr,
      c.start_date, c.end_date, c.grace_period_days, c.visibility, c.status, c.created_at AS c_created_at,
      c.enrollment_open, c.archived_on, c.manage_version,
      m.id AS m_id, m.challenge_id, m.user_id, m.status AS m_status, m.joined_at, m.created_at AS m_created_at
     FROM memberships m
     JOIN challenges c ON c.id = m.challenge_id
     WHERE m.user_id = ? AND m.status = 'approved' AND c.status = 'active' AND c.archived_on IS NULL
     ORDER BY c.created_at DESC, c.id DESC`,
    [userId]
  );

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
      enrollment_open: row['enrollment_open'] as Challenge['enrollment_open'],
      archived_on: row['archived_on'] as Challenge['archived_on'],
      manage_version: row['manage_version'] as number,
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

export async function getReadingOptions(db: DbClient, challengeId: number, userId: number, allowGrace = false) {
  const [challenge, membership] = await Promise.all([
    getChallengeById(db, challengeId),
    findByChallengeAndUser(db, challengeId, userId),
  ]);
  if (!challenge) {
    throw new ReadingLogError('not_found', 'Challenge not found.');
  }
  if (membership?.status !== 'approved') {
    throw new ReadingLogError('not_found', 'You must be an approved member of this challenge to log reading.');
  }
  if ((challenge.archived_on !== null || challenge.status !== 'active')
    && !(allowGrace && await getReadingDayPolicy(db, challengeId))) {
    throw new ReadingLogError('closed', 'Reading can only be logged while the challenge is active.');
  }
  const commitments = await listCommitmentsByMembership(db, membership.id, true);
  return { challenge, membership, commitments, today: todayEAT() };
}

export async function getEditableLog(
  db: DbClient, input: Pick<LogReadingInput, 'userId' | 'challengeId' | 'commitmentId' | 'logDate'>,
) {
  const { challenge, membership, commitments, today } = await getReadingOptions(db, input.challengeId, input.userId, true);
  const book = commitments.find((candidate) => candidate.id === input.commitmentId);
  if (!book) {
    throw new ReadingLogError('not_found', 'Selected book commitment does not belong to your membership.');
  }
  if (!isValidDateString(input.logDate)) {
    throw new ReadingLogError('invalid_field', 'Log date must be a valid YYYY-MM-DD date.');
  }
  if (input.logDate > today) {
    throw new ReadingLogError('invalid_field', `Cannot log reading for a future date (${input.logDate}). Today in EAT is ${today}.`);
  }
  if (input.logDate < challenge.start_date) {
    throw new ReadingLogError('invalid_field', `Cannot log reading before the challenge start date (${challenge.start_date}).`);
  }
  if (challenge.end_date && input.logDate > challenge.end_date) {
    throw new ReadingLogError('invalid_field', `Cannot log reading after the challenge end date (${challenge.end_date}).`);
  }
  const policy = await getReadingDayPolicy(db, challenge.id);
  if (policy && (input.logDate < policy.nextDate || new Date().toISOString() >= readingDeadline(input.logDate, challenge.grace_period_days))) {
    throw new ReadingLogError('closed', 'The grace period ended for this reading date.');
  }
  if (policy && input.logDate < dateToEAT(book.created_at)) {
    throw new ReadingLogError('closed', 'This book was not assigned to the challenge on that date.');
  }
  if (!commitmentApplies(book, input.logDate)
    || (book.effective_on !== null && input.logDate < dateToEAT(membership.joined_at ?? membership.created_at))) {
    throw new ReadingLogError('closed', 'This book was not assigned to the challenge on that date.');
  }
  const lastChange = await db.get<{ action: string }>(
    `SELECT action FROM challenge_lifecycle
     WHERE challenge_id = ? AND effective_date <= ? AND action IN ('pause', 'resume')
     ORDER BY effective_date DESC, id DESC LIMIT 1`, [challenge.id, input.logDate],
  );
  if (lastChange?.action === 'pause') {
    throw new ReadingLogError('closed', 'This challenge was paused on that date.');
  }
  const existing = await getByKey(db, membership.id, input.commitmentId, input.logDate);
  return { challenge, membership, commitments, book, existing };
}

export async function logReading(
  db: DbClient,
  input: LogReadingInput
): Promise<LogReadingResult> {
  const { challenge, membership, commitments, existing } = await getEditableLog(db, input);
  if (!Number.isInteger(input.pagesRead) || input.pagesRead < 0 || input.pagesRead > 50_000) {
    throw new ReadingLogError('invalid_field', 'Pages read must be a whole number between 0 and 50,000.');
  }
  if ((input.note?.trim().length ?? 0) > 300) {
    throw new ReadingLogError('invalid_field', 'The note must be at most 300 characters.');
  }

  const log = await upsert(db, {
    membershipId: membership.id,
    commitmentId: input.commitmentId,
    logDate: input.logDate,
    pagesRead: input.pagesRead,
    note: input.note,
    preserveNote: input.preserveNote,
  });

  if (!log) {
    await getEditableLog(db, input);
    throw new ReadingLogError('invalid_field', 'The entry exceeds the book’s remaining pages. Check earlier entries or switch editions.');
  }

  const logsOnDate = await getByMembershipAndDate(db, membership.id, input.logDate);
  const totalPagesOnDate = logsOnDate.reduce((sum, item) => sum + item.pages_read, 0);
  const policy = await getReadingDayPolicy(db, challenge.id);
  const modern = policy && input.logDate >= policy.firstDate;
  const dailyTarget = await dailyReadingTarget(
    db, membership.id,
    modern ? commitments.filter((book) => eligibleOn(challenge, membership, book, input.logDate)) : commitments,
    input.logDate, modern ? 0 : challenge.penalty_birr,
  );

  return {
    log,
    wasUpdate: existing !== null,
    totalPagesOnDate,
    dailyTarget,
    targetMet: totalPagesOnDate >= dailyTarget,
  };
}

function eligibleOn(challenge: Challenge, member: Membership, book: Commitment, date: string) {
  const joined = dateToEAT(member.joined_at ?? member.created_at);
  const firstFullDay = member.user_id === challenge.owner_id ? joined : addDays(joined, 1);
  return date >= firstFullDay && date >= challenge.start_date && date >= dateToEAT(book.created_at)
    && (challenge.end_date === null || date <= challenge.end_date);
}

export async function setInitialCommitmentsForApprovedMember(
  db: DbClient,
  challengeId: number,
  userId: number,
  items: CommitmentInput[]
): Promise<{ ok: true; commitments: Commitment[] } | {
  ok: false; code: 'not_approved' | 'already_set_up' | 'invalid_commitment' | 'closed'; reasons: string[];
}> {
  const membership = await findByChallengeAndUser(db, challengeId, userId);
  if (!membership || membership.status !== 'approved') {
    return { ok: false, code: 'not_approved', reasons: ['You are not an approved member of this challenge.'] };
  }
  const challenge = await getChallengeById(db, challengeId);
  if (!challenge || !canReviewRequests(challenge)) {
    return { ok: false, code: 'closed', reasons: ['Book setup is available while the challenge is active.'] };
  }
  const existing = await listCommitmentsByMembership(db, membership.id, true);
  if (existing.some(book => !book.retired_on || book.retired_on > todayEAT())) {
    return { ok: false, code: 'already_set_up', reasons: ['Commitments are already set for this challenge.'] };
  }

  const rules = await getChallengeRules(db, challengeId);
  const validation = validateCommitments(rules, items);
  if (!validation.valid) {
    return { ok: false, code: 'invalid_commitment', reasons: validation.reasons };
  }

  const created = await insertInitialCommitments(db, membership.id, existing.length
    ? items.map(item => ({ ...item, effectiveOn: todayEAT() })) : items);
  if (!created) return { ok: false, code: 'already_set_up', reasons: ['Books are already set up or the membership changed.'] };
  return { ok: true, commitments: created };
}

export async function listChallengeMembersProgress(
  db: DbClient,
  challengeId: number,
  page?: { limit: number; offset: number },
): Promise<MemberProgressSummary[]> {
  const members = page ? db.all<Membership>(
    `SELECT * FROM memberships WHERE challenge_id = ? AND status = 'approved'
     ORDER BY created_at, id LIMIT ? OFFSET ?`, [challengeId, page.limit, page.offset],
  ) : listByChallenge(db, challengeId, 'approved');
  const [memberships, challenge, policy] = await Promise.all([
    members, getChallengeById(db, challengeId), getReadingDayPolicy(db, challengeId),
  ]);
  if (!challenge) return [];
  const today = todayEAT();
  const modern = policy && today >= policy.firstDate;
  const result: MemberProgressSummary[] = [];

  for (const membership of memberships) {
    const user = await findUserById(db, membership.user_id);
    if (!user) continue;

    const commitments = await db.all<Commitment & { total: number; earlier: number; today: number }>(
      `SELECT b.*, COALESCE(SUM(l.pages_read), 0) AS total,
          COALESCE(SUM(CASE WHEN l.log_date < ? THEN l.pages_read ELSE 0 END), 0) AS earlier,
          COALESCE(SUM(CASE WHEN l.log_date = ? THEN l.pages_read ELSE 0 END), 0) AS today
       FROM commitments b LEFT JOIN reading_logs l ON l.commitment_id = b.id AND l.membership_id = b.membership_id
       WHERE b.membership_id = ? GROUP BY b.id ORDER BY b.id`,
      [today, today, membership.id],
    );
    const dailyTarget = commitments.reduce((sum, book) => {
      if (modern && !eligibleOn(challenge, membership, book, today)) return sum;
      return sum + commitmentTarget(book, book.earlier, today, modern ? 0 : challenge.penalty_birr);
    }, 0);
    const totalPagesLogged = commitments.reduce((sum, book) => sum + book.total, 0);
    const todayPagesLogged = commitments.reduce((sum, book) => sum + book.today, 0);

    result.push({
      membership,
      user,
      booksCount: commitments.filter((book) => commitmentApplies(book, today)).length,
      dailyTarget,
      totalPagesLogged,
      todayPagesLogged,
      activeBooks: commitments.filter((book) => commitmentApplies(book, today))
        .map((book) => calculateBookProgress(book, book.total)),
    });
  }

  return result;
}

function calculateBookProgress(commitment: Commitment, totalPagesLogged: number): BookProgress {
  return {
    commitment,
    totalPagesLogged,
    percentComplete: Math.min(100, Math.round(
      (commitment.starting_page + totalPagesLogged) / commitment.total_pages * 100,
    )),
  };
}

export async function getMemberReadingDetails(
  db: DbClient,
  challengeId: number,
  membershipId: number,
  logLimit = 15
): Promise<MemberReadingDetails | null> {
  const challenge = await getChallengeById(db, challengeId);
  if (!challenge) return null;

  const membership = await findMembershipById(db, membershipId);
  if (!membership || membership.challenge_id !== challengeId || membership.status !== 'approved') {
    return null;
  }

  const user = await findUserById(db, membership.user_id);
  if (!user) return null;

  const commitments = await listCommitmentsByMembership(db, membership.id, true);
  const bookTitleById = new Map<number, string>(
    commitments.map((c) => [c.id, c.book_title])
  );
  const today = todayEAT();
  const policy = await getReadingDayPolicy(db, challenge.id);
  const modern = policy && today >= policy.firstDate;
  const dailyTarget = await dailyReadingTarget(db, membership.id,
    modern ? commitments.filter((book) => eligibleOn(challenge, membership, book, today)) : commitments,
    today, modern ? 0 : challenge.penalty_birr);
  const [todayLogs, logs, commitmentTotals] = await Promise.all([
    getByMembershipAndDate(db, membership.id, today),
    listLogsByMembership(db, membership.id, logLimit),
    Promise.all(commitments.map((c) => sumPagesByCommitment(db, c.id))),
  ]);

  const todayPagesLogged = todayLogs.reduce((sum, l) => sum + l.pages_read, 0);

  const bookProgress = commitments.map((book, index) => calculateBookProgress(book, commitmentTotals[index] ?? 0));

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
    bookProgress: bookProgress.filter(({ commitment, totalPagesLogged }) =>
      commitmentApplies(commitment, today) || (commitment.retired_on !== null && totalPagesLogged > 0)),
    recentLogs,
  };
}
