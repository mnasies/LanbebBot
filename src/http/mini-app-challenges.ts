import { formatUserLabel } from '../core/models/user';
import type { DbClient } from '../core/db';
import { listByMembership } from '../core/models/commitment';
import { findByChallengeAndUser, listByChallenge } from '../core/models/membership';
import { dateToEAT, todayEAT } from '../core/date';
import { getReadingDayPolicy } from '../core/services/reading-days';
import { canEditSchedule, canEnroll, canReviewRequests, managementActions } from '../core/services/challenge-management';
import {
  getChallengeDetails,
  getPublicChallengePage,
  listChallengesForUser,
  lookupInviteToken,
  type ChallengeDetails,
} from '../core/services/challenge';
import type { Challenge, Membership, MembershipStatus } from '../core/types';
import type {
  ChallengeRole, MiniAppChallengeDetails, MiniAppChallengeList, MiniAppChallengeSummary, MiniAppPublicPage,
} from '../mini-app/contracts';

function roleFor(challenge: Challenge, viewerId: number, status?: MembershipStatus | null): ChallengeRole {
  if (challenge.owner_id === viewerId) return 'owner';
  if (status === 'approved') return 'member';
  if (status === 'pending') return 'pending';
  return 'visitor';
}

function summary(challenge: Challenge, role: ChallengeRole): MiniAppChallengeSummary {
  return {
    id: challenge.id,
    name: challenge.name,
    penaltyBirr: challenge.penalty_birr,
    visibility: challenge.visibility,
    status: challenge.status === 'active' && challenge.end_date !== null && challenge.end_date < todayEAT() ? 'ended' : challenge.status,
    archivedOn: challenge.archived_on,
    role,
  };
}

export async function myChallenges(db: DbClient, viewerId: number): Promise<MiniAppChallengeList> {
  const challenges = await listChallengesForUser(db, viewerId, true);
  return {
    challenges: challenges.filter((item) => item.membership_status !== 'rejected')
      .map((item) => summary(item, roleFor(item, viewerId, item.membership_status))),
    declined: challenges.filter((item) => item.membership_status === 'rejected')
      .map((item) => ({ id: item.id, name: item.name })),
  };
}

export async function publicChallenges(db: DbClient, viewerId: number, page: number): Promise<MiniAppPublicPage> {
  const result = await getPublicChallengePage(db, page);
  return {
    ...result,
    challenges: await Promise.all(result.challenges.map(async (item) => {
      const membership = await findByChallengeAndUser(db, item.id, viewerId);
      return summary(item, roleFor(item, viewerId, membership?.status));
    })),
  };
}

async function toDetails(
  db: DbClient,
  details: ChallengeDetails,
  role: ChallengeRole,
  membership: Membership | null,
): Promise<MiniAppChallengeDetails> {
  const { challenge, owner, rules, memberCount } = details;
  const [pendingCount, needsInitialBooks, scheduleEditable, readingDayPolicy] = await Promise.all([
    role === 'owner' ? listByChallenge(db, challenge.id, 'pending').then((items) => items.length) : 0,
    membership?.status === 'approved'
      ? listByMembership(db, membership.id).then((items) => items.length === 0)
      : false,
    role === 'owner' ? canEditSchedule(db, challenge) : false,
    getReadingDayPolicy(db, challenge.id),
  ]);
  return {
    ...summary(challenge, role),
    ...(readingDayPolicy ? { finalizedDaysFrom: readingDayPolicy.firstDate } : {}),
    ...(role === 'member' || role === 'owner' ? {
      canChangeParticipation: challenge.penalty_birr === 0
        || Boolean(readingDayPolicy && readingDayPolicy.firstDate <= dateToEAT(challenge.created_at)),
    } : {}),
    ...(membership?.status === 'rejected' ? { applicationStatus: 'declined' as const } : {}),
    description: challenge.description,
    ownerReaderId: challenge.owner_id,
    ownerName: owner ? formatUserLabel(owner) : null,
    startDate: challenge.start_date,
    endDate: challenge.end_date,
    acceptingApplications: canEnroll(challenge),
    reviewingApplications: canReviewRequests(challenge),
    management: role === 'owner'
      ? { version: challenge.manage_version, scheduleEditable,
        actions: managementActions(challenge, todayEAT(), Boolean(readingDayPolicy && todayEAT() >= readingDayPolicy.firstDate)) }
      : null,
    gracePeriodDays: challenge.grace_period_days,
    memberCount,
    rules: rules.map((rule) => ({ type: rule.rule_type, params: rule.params })),
    pendingCount,
    needsInitialBooks,
  };
}

export async function challengeDetail(
  db: DbClient, challengeId: number, viewerId: number,
): Promise<MiniAppChallengeDetails | null> {
  const [details, membership] = await Promise.all([
    getChallengeDetails(db, challengeId),
    findByChallengeAndUser(db, challengeId, viewerId),
  ]);
  if (!details) return null;
  const role = roleFor(details.challenge, viewerId, membership?.status);
  if (role === 'visitor' && (details.challenge.visibility !== 'public' || details.challenge.status !== 'active'
    || details.challenge.archived_on !== null || (details.challenge.end_date !== null && details.challenge.end_date < todayEAT()))) {
    return null;
  }
  return toDetails(db, details, role, membership);
}

export async function invitePreview(db: DbClient, token: string, viewerId: number) {
  const result = await lookupInviteToken(db, token);
  if (result.status !== 'ok') return { status: result.status };
  const { details } = result;
  const membership = await findByChallengeAndUser(db, details.challenge.id, viewerId);
  const role = roleFor(details.challenge, viewerId, membership?.status);
  if (role === 'visitor' && details.challenge.archived_on !== null) return { status: 'closed' as const };
  return {
    status: 'ok' as const,
    details: await toDetails(db, details, role, membership),
  };
}
