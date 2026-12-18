import { isValidDateString, todayEAT } from '../date';
import type { DbClient } from '../db';
import { getById } from '../models/challenge';
import type { Challenge } from '../types';
import { getReadingDayPolicy } from './reading-days';

export type ChallengeAction = 'pause' | 'resume' | 'end' | 'archive' | 'restore' | 'close_enrollment' | 'open_enrollment';

export class ChallengeManagementError extends Error {
  constructor(readonly code: 'not_found' | 'invalid_field' | 'closed' | 'conflict', message: string) {
    super(message);
  }
}

export function canReviewRequests(challenge: Challenge, date = todayEAT()): boolean {
  return challenge.status === 'active' && challenge.archived_on === null
    && (challenge.end_date === null || challenge.end_date >= date);
}

export function canEnroll(challenge: Challenge, date = todayEAT()): boolean {
  return challenge.enrollment_open === 1 && canReviewRequests(challenge, date);
}

const noSharedActivity = `NOT EXISTS (
  SELECT 1 FROM memberships m WHERE m.challenge_id = challenges.id AND m.user_id <> challenges.owner_id
) AND NOT EXISTS (
  SELECT 1 FROM reading_logs l JOIN memberships m ON m.id = l.membership_id WHERE m.challenge_id = challenges.id
) AND NOT EXISTS (
  SELECT 1 FROM finalized_reading_days f WHERE f.challenge_id = challenges.id
)`;

export async function canEditSchedule(db: DbClient, challenge: Challenge): Promise<boolean> {
  if (!canReviewRequests(challenge)) return false;
  const row = await db.get<{ editable: number }>(`SELECT ${noSharedActivity} AS editable FROM challenges WHERE id = ?`, [challenge.id]);
  return Boolean(row?.editable);
}

export function managementActions(challenge: Challenge, date = todayEAT(), finalizedDays = false): ChallengeAction[] {
  if (challenge.archived_on !== null) return ['restore'];
  if (challenge.status === 'ended' || (challenge.end_date !== null && challenge.end_date < date)) return ['archive'];

  const actions: ChallengeAction[] = [];
  const canReschedule = challenge.penalty_birr === 0 || finalizedDays;
  if (challenge.status === 'paused') {
    actions.push('archive');
    if (canReschedule) actions.push('resume');
    if (canReschedule && date >= challenge.start_date) actions.push('end');
    return actions;
  }
  actions.push(challenge.enrollment_open ? 'close_enrollment' : 'open_enrollment');
  if (canReschedule) actions.push('pause');
  if (canReschedule && date >= challenge.start_date) actions.push('end');
  return actions;
}

async function ownedChallenge(db: DbClient, challengeId: number, userId: number, version: number) {
  const challenge = await getById(db, challengeId);
  if (!challenge || challenge.owner_id !== userId) {
    throw new ChallengeManagementError('not_found', 'Challenge not found.');
  }
  if (challenge.manage_version !== version) throw stale();
  return challenge;
}

function stale() {
  return new ChallengeManagementError('conflict', 'Challenge activity changed. Refresh and try again.');
}

export async function updateChallengeDetails(db: DbClient, input: {
  challengeId: number; userId: number; version: number; name: string; description: string | null; endDate?: string | null;
}) {
  const challenge = await ownedChallenge(db, input.challengeId, input.userId, input.version);
  if (challenge.archived_on !== null) {
    throw new ChallengeManagementError('closed', 'Restore this challenge to edit its details.');
  }
  const date = todayEAT();
  const endDate = input.endDate === undefined ? challenge.end_date : input.endDate;
  const changingDate = endDate !== challenge.end_date;
  if (changingDate && endDate !== null && (!isValidDateString(endDate) || endDate < challenge.start_date || endDate < date)) {
    throw new ChallengeManagementError('invalid_field', 'Choose an end date on or after the start date and today in EAT.');
  }
  if (changingDate && !await canEditSchedule(db, challenge)) {
    throw new ChallengeManagementError('closed', 'The end date is locked after enrollment or reading begins.');
  }

  const result = await db.run(
    `UPDATE challenges SET name = ?, description = ?, end_date = ?, manage_version = manage_version + 1
     WHERE id = ? AND owner_id = ? AND manage_version = ? AND archived_on IS NULL
       AND (? = 0 OR (${noSharedActivity}))`,
    [input.name, input.description, endDate, input.challengeId, input.userId, input.version, Number(changingDate)],
  );
  if (result.changes !== 1) throw stale();
}

export async function changeChallengeActivity(
  db: DbClient, challengeId: number, userId: number, version: number, action: ChallengeAction,
) {
  const challenge = await ownedChallenge(db, challengeId, userId, version);
  const date = todayEAT();
  const policy = await getReadingDayPolicy(db, challenge.id);
  if (!managementActions(challenge, date, Boolean(policy && date >= policy.firstDate)).includes(action)) {
    throw new ChallengeManagementError('closed', 'This action is unavailable for the challenge’s current status or penalty rules.');
  }
  const naturallyEnded = challenge.end_date !== null && challenge.end_date < date;
  const status = action === 'pause' ? 'paused' : action === 'resume' ? 'active'
    : action === 'end' || (action === 'archive' && naturallyEnded && challenge.status === 'active') ? 'ended' : challenge.status;
  const archivedOn = action === 'archive' ? date : action === 'restore' ? null : challenge.archived_on;
  const enrollmentOpen = action === 'open_enrollment' ? 1 : action === 'close_enrollment' ? 0 : challenge.enrollment_open;
  const endDate = action === 'end' ? date : challenge.end_date;
  const [result] = await db.batch([
    {
      sql: `UPDATE challenges SET status = ?, archived_on = ?, enrollment_open = ?, end_date = ?, manage_version = manage_version + 1
        WHERE id = ? AND owner_id = ? AND manage_version = ?`,
      params: [status, archivedOn, enrollmentOpen, endDate, challenge.id, userId, version],
    },
    {
      sql: `INSERT INTO challenge_lifecycle(challenge_id, action, effective_date)
        SELECT ?, ?, ? WHERE changes() = 1`,
      params: [challenge.id, action, date],
    },
  ]);
  if (result?.changes !== 1) throw stale();
}
