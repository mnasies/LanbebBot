import { formatUserLabel } from '../core/models/user';
import type { DbClient } from '../core/db';
import { findByChallengeAndUser } from '../core/models/membership';
import { getMemberReadingDetails, listChallengeMembersProgress, type BookProgress } from '../core/services/reading-log';

function memberBook(book: BookProgress) {
  return {
    title: book.commitment.book_title, totalPages: book.commitment.total_pages,
    pagesPerDay: book.commitment.pages_per_day,
    pagesLogged: book.totalPagesLogged, percentComplete: book.percentComplete,
    ...(book.commitment.starting_page > 0 ? { startingPage: book.commitment.starting_page } : {}),
  };
}

export function memberRoute(path: string): { challengeId: number; membershipId?: number } | null {
  const [, challenge, member] = /^\/api\/challenges\/(\d+)\/members(?:\/(\d+))?$/.exec(path) ?? [];
  const challengeId = Number(challenge);
  if (!Number.isSafeInteger(challengeId) || challengeId < 1) return null;
  if (member === undefined) return { challengeId };
  const membershipId = Number(member);
  return Number.isSafeInteger(membershipId) && membershipId > 0 ? { challengeId, membershipId } : null;
}

export async function memberProgress(
  db: DbClient, userId: number, { challengeId, membershipId }: NonNullable<ReturnType<typeof memberRoute>>,
  page: number,
) {
  const viewer = await findByChallengeAndUser(db, challengeId, userId);
  if (viewer?.status !== 'approved') return null;
  if (membershipId === undefined) {
    const size = 8;
    const items = await listChallengeMembersProgress(db, challengeId, { limit: size + 1, offset: page * size });
    return { hasNext: items.length > size, members: items.slice(0, size).map((item) => ({
      id: item.membership.id, readerId: item.membership.user_id, name: formatUserLabel(item.user),
      dailyTarget: item.dailyTarget, todayPagesLogged: item.todayPagesLogged,
      books: item.activeBooks.map(memberBook),
    })) };
  }

  const item = await getMemberReadingDetails(db, challengeId, membershipId);
  if (!item) return null;
  return {
    name: formatUserLabel(item.user),
    canRemove: item.user.id !== item.challenge.owner_id,
    dailyTarget: item.dailyTarget,
    todayPagesLogged: item.todayPagesLogged,
    books: item.bookProgress.map(memberBook),
    recentLogs: item.recentLogs.map(({ log, bookTitle }) => ({
      bookTitle, date: log.log_date, pagesRead: log.pages_read, note: log.note,
    })),
  };
}
