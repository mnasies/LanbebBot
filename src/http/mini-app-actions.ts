import { notifyJoinDecision, notifyJoinRequest, type TelegramJoinApi } from '../bot/join-notifications';
import { addDays, isValidDateString, todayEAT } from '../core/date';
import type { DbClient } from '../core/db';
import { sanitizeText } from '../core/input';
import { getById as getChallengeById } from '../core/models/challenge';
import { listByMembership, type CommitmentInput } from '../core/models/commitment';
import { listByChallenge } from '../core/models/membership';
import { findById as findUserById } from '../core/models/user';
import { createChallenge, createInviteLink, minimumRules } from '../core/services/challenge';
import { canEnroll, changeChallengeActivity, ChallengeManagementError, updateChallengeDetails, type ChallengeAction } from '../core/services/challenge-management';
import { JoinReviewError, reviewJoinRequest, submitJoinRequest } from '../core/services/commitment';
import { replaceChallengeBook } from '../core/services/book-replacement';
import { getLibraryBook, LibraryError } from '../core/services/library';
import { ReadingLogError, setInitialCommitmentsForApprovedMember } from '../core/services/reading-log';
import { closeParticipation, inviteInventory, revokeInvite } from '../core/services/participation';
import { getReadingDayPolicy } from '../core/services/reading-days';
import type { User } from '../core/types';

export type Action =
  | { kind: 'create' }
  | { kind: 'edit' | 'activity' | 'replace'; challengeId: number }
  | { kind: 'invite' | 'invites' | 'participation' | 'join' | 'queue' | 'setup'; challengeId: number }
  | { kind: 'revoke'; challengeId: number; inviteId: number }
  | { kind: 'decision'; challengeId: number; membershipId: number };

interface ActionContext {
  db: DbClient;
  actor: User;
  telegram?: TelegramJoinApi;
  botUsername?: string;
  miniAppUrl?: string;
  finalizedDays?: boolean;
}

function failure(error: string, status: number, reasons?: string[]) {
  return { status, data: { error, reasons } };
}

function validInteger(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function managementFailure(error: unknown) {
  if (!(error instanceof ChallengeManagementError)) throw error;
  const status = error.code === 'not_found' ? 404 : error.code === 'invalid_field' ? 400 : 409;
  return failure(error.code, status, status === 404 ? undefined : [error.message]);
}

const activities = new Set<unknown>(['pause', 'resume', 'end', 'archive', 'restore', 'close_enrollment', 'open_enrollment']);

function cleanDescription(value: string | null | undefined) {
  return value ? sanitizeText(value) || null : null;
}

async function readBooks(db: DbClient, userId: number, value: unknown): Promise<CommitmentInput[] | null> {
  if (!Array.isArray(value) || value.length > 50) return null;
  const books: CommitmentInput[] = [];
  const selected = new Set<number>();
  for (const item of value) {
    if (!item || typeof item.pagesPerDay !== 'number') return null;
    const { libraryBookId, startingPage } = item;
    let existing;
    if (libraryBookId !== undefined) {
      if (!validInteger(libraryBookId, 1, Number.MAX_SAFE_INTEGER) || selected.has(libraryBookId)) return null;
      try {
        existing = await getLibraryBook(db, userId, libraryBookId);
      } catch (error) {
        if (error instanceof LibraryError && error.code === 'not_found') return null;
        throw error;
      }
      selected.add(libraryBookId);
    } else if (typeof item.bookTitle !== 'string' || (item.bookAuthor != null && typeof item.bookAuthor !== 'string')
      || typeof item.totalPages !== 'number') return null;

    const totalPages: number = existing?.total_pages ?? item.totalPages;
    const start = startingPage ?? existing?.position ?? 0;
    if (!validInteger(start, 0, totalPages - 1)) return null;
    books.push({
      bookTitle: existing?.title ?? sanitizeText(item.bookTitle),
      bookAuthor: existing ? existing.author : item.bookAuthor == null ? null : sanitizeText(item.bookAuthor),
      totalPages, pagesPerDay: item.pagesPerDay, libraryBookId: existing?.id, startingPage: start,
      effectiveOn: existing || startingPage !== undefined ? todayEAT() : undefined,
    });
  }
  return books;
}

async function create(db: DbClient, actor: User, body: Record<string, unknown> | null, finalizedDays?: boolean) {
  const { name, description, penaltyBirr, startDate, endDate, gracePeriodDays, visibility, minBooks, minPages } = body ?? {};
  const cleanName = typeof name === 'string' ? sanitizeText(name) : '';
  if (
    cleanName.length < 2 || cleanName.length > 100 || !validInteger(penaltyBirr, 0, 1_000_000)
    || typeof startDate !== 'string' || !isValidDateString(startDate) || !validInteger(gracePeriodDays, 0, 365)
    || (endDate != null && (typeof endDate !== 'string' || !isValidDateString(endDate) || endDate < startDate))
    || (description != null && (typeof description !== 'string' || description.length > 500))
    || (visibility !== 'private' && visibility !== 'public')
    || (minBooks !== undefined && !validInteger(minBooks, 1, 50))
    || (minPages !== undefined && !validInteger(minPages, 1, 10_000))
  ) {
    return failure('invalid_field', 400, ['Check the challenge details. An end date must be on or after the start date.']);
  }
  const challenge = await createChallenge(db, {
    ownerId: actor.id, name: cleanName, description: cleanDescription(description),
    penaltyBirr, startDate, endDate, gracePeriodDays, visibility, finalizedDays,
  }, minimumRules(minBooks, minPages));
  return { status: 201, data: { challengeId: challenge.id } };
}

async function manage(db: DbClient, actor: User, challengeId: number, kind: 'edit' | 'activity', body: Record<string, unknown> | null) {
  const { version, name, description, endDate, action } = body ?? {};
  if (!validInteger(version, 0, Number.MAX_SAFE_INTEGER)) return failure('invalid_field', 400);
  try {
    if (kind === 'activity') {
      if (!activities.has(action)) return failure('invalid_field', 400);
      await changeChallengeActivity(db, challengeId, actor.id, version, action as ChallengeAction);
    } else {
      const cleanName = typeof name === 'string' ? sanitizeText(name) : '';
      if (cleanName.length < 2 || cleanName.length > 100
        || (description != null && (typeof description !== 'string' || description.length > 500))
        || (endDate != null && typeof endDate !== 'string')) return failure('invalid_field', 400);
      await updateChallengeDetails(db, {
        challengeId, userId: actor.id, version, name: cleanName, description: cleanDescription(description), endDate,
      });
    }
    return { status: 200, data: { status: 'saved' } };
  } catch (error) {
    return managementFailure(error);
  }
}

export async function runChallengeAction(
  action: Action, body: Record<string, unknown> | null, { db, actor, telegram, botUsername, miniAppUrl, finalizedDays }: ActionContext
) {
  if (action.kind === 'create') return create(db, actor, body, finalizedDays);
  const { challengeId } = action;
  if (action.kind === 'edit' || action.kind === 'activity') return manage(db, actor, challengeId, action.kind, body);
  if (action.kind === 'participation') {
    const { reason, membershipId } = body ?? {};
    if (reason !== 'withdraw' && reason !== 'leave' && reason !== 'remove') return failure('invalid_field', 400);
    if (reason === 'remove' && !validInteger(membershipId, 1, Number.MAX_SAFE_INTEGER)) return failure('invalid_field', 400);
    const saved = await closeParticipation(db, {
      challengeId, actorId: actor.id, reason, membershipId: reason === 'remove' ? Number(membershipId) : undefined,
    });
    return saved ? { status: 200, data: { status: 'saved' } } : failure('closed', 409, ['This participation change is unavailable.']);
  }
  if (action.kind === 'invite' || action.kind === 'invites' || action.kind === 'revoke' || action.kind === 'queue' || action.kind === 'decision') {
    const challenge = await getChallengeById(db, challengeId);
    if (!challenge || challenge.owner_id !== actor.id) return failure('not_found', 404);
    if (action.kind === 'invite' && !canEnroll(challenge)) {
      return failure('closed', 409, ['This challenge is not accepting new invitations.']);
    }
  }

  if (action.kind === 'invites') return { status: 200, data: { invites: await inviteInventory(db, challengeId, actor.id) } };
  if (action.kind === 'revoke') {
    const revoked = await revokeInvite(db, challengeId, actor.id, action.inviteId);
    return revoked ? { status: 200, data: { status: 'revoked' } } : failure('not_found', 404);
  }
  if (action.kind === 'invite') {
    const username = botUsername ?? (await telegram?.getMe())?.username;
    if (!username || !/^[A-Za-z0-9_]{1,32}$/.test(username)) return failure('app_unavailable', 503);
    try {
      const { through, maxUses } = body ?? {};
      if ((maxUses != null && !validInteger(maxUses, 1, 10_000))
        || (through != null && (typeof through !== 'string' || !isValidDateString(through) || through < todayEAT()))) {
        return failure('invalid_field', 400, ['Choose a future expiry or leave it empty, and enter a valid use limit.']);
      }
      const invite = await createInviteLink(db, challengeId, actor.id, {
        maxUses: typeof maxUses === 'number' ? maxUses : null,
        expiresAt: typeof through === 'string' ? new Date(`${addDays(through, 1)}T00:00:00+03:00`).toISOString() : null,
      });
      return { status: 201, data: { inviteUrl: `https://t.me/${username}?start=invite_${invite.token}` } };
    } catch (error) {
      return managementFailure(error);
    }
  }
  if (action.kind === 'queue') {
    const pending = await listByChallenge(db, challengeId, 'pending');
    const requests = await Promise.all(pending.map(async (membership) => {
      const [applicant, commitments] = await Promise.all([
        findUserById(db, membership.user_id), listByMembership(db, membership.id),
      ]);
      return {
        id: membership.id,
        readerId: membership.user_id,
        name: applicant ? [applicant.first_name, applicant.last_name].filter(Boolean).join(' ') : 'Unknown reader',
        username: applicant?.username ?? null,
        books: commitments.map((book) => ({
          bookTitle: book.book_title, bookAuthor: book.book_author,
          totalPages: book.total_pages, pagesPerDay: book.pages_per_day,
          ...(book.starting_page > 0 ? { startingPage: book.starting_page } : {}),
        })),
      };
    }));
    return { status: 200, data: { requests } };
  }
  if (action.kind === 'decision') {
    const decision = body?.['decision'];
    if (decision !== 'approved' && decision !== 'rejected') return failure('invalid_field', 400);
    try {
      const result = await reviewJoinRequest(db, action.membershipId, actor.id, decision, challengeId);
      if (telegram && !await getReadingDayPolicy(db, challengeId)) await notifyJoinDecision(telegram, result, miniAppUrl);
      return { status: 200, data: { status: result.membership.status } };
    } catch (error) {
      if (!(error instanceof JoinReviewError)) throw error;
      if (error.code === 'closed') return failure('closed', 409, [error.message]);
      return error.code === 'not_pending' ? failure('not_pending', 409, [error.message]) : failure('not_found', 404);
    }
  }

  if (action.kind === 'replace') {
    const commitmentId = body?.['commitmentId'];
    const [replacement] = await readBooks(db, actor.id, [body?.['book']]) ?? [];
    if (!replacement || !validInteger(commitmentId, 1, Number.MAX_SAFE_INTEGER)) return failure('invalid_commitment', 400);
    try {
      return { status: 200, data: await replaceChallengeBook(db, actor.id, challengeId, commitmentId, replacement) };
    } catch (error) {
      if (!(error instanceof ReadingLogError)) throw error;
      const status = error.code === 'not_found' ? 404 : error.code === 'closed' ? 409 : 400;
      return failure(error.code, status, status === 404 ? undefined : [error.message]);
    }
  }
  const books = await readBooks(db, actor.id, body?.['books']);
  if (!books) return failure('invalid_commitment', 400, ['Enter a title, total pages and daily target for each book.']);
  if (action.kind === 'setup') {
    const result = await setInitialCommitmentsForApprovedMember(db, challengeId, actor.id, books);
    if (result.ok) return { status: 201, data: { status: 'saved' } };
    if (result.code === 'not_approved') return failure('not_found', 404);
    return failure(result.code, result.code === 'already_set_up' || result.code === 'closed' ? 409 : 400, result.reasons);
  }

  const invite = body?.['inviteToken'];
  if (invite !== undefined && (typeof invite !== 'string' || invite.length > 128)) {
    return failure('invalid_invite', 404);
  }
  const result = await submitJoinRequest(db, challengeId, actor.id, books, invite);
  if (!result.ok) {
    switch (result.code) {
      case 'not_found':
      case 'invalid_invite':
        return failure('invalid_invite', 404);
      case 'expired_invite':
      case 'exhausted_invite':
        return failure(result.code, 410, result.reasons);
      case 'invalid_commitment':
        return failure(result.code, 400, result.reasons);
      default:
        return failure(result.code, 409, result.reasons);
    }
  }
  if (telegram && !await getReadingDayPolicy(db, challengeId)) await notifyJoinRequest(telegram, db, actor, result, miniAppUrl);
  return { status: 201, data: { status: result.membership.status } };
}
