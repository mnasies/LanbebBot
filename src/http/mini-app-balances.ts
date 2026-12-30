import type { DbClient } from '../core/db';
import { getBalances, getUserBalances, summarizeBalances } from '../core/services/balance';
import type { UserChallengeBalances } from '../core/types';

export function balanceRoute(path: string): { challengeId?: number } | null {
  if (path === '/api/me/balances') return {};
  const challengeId = Number(/^\/api\/challenges\/(\d+)\/balance$/.exec(path)?.[1]);
  return Number.isSafeInteger(challengeId) && challengeId > 0 ? { challengeId } : null;
}

function forDisplay({ memberBalances, ...challenge }: UserChallengeBalances) {
  return {
    ...challenge,
    memberBalances: memberBalances.map(({ otherMemberId, otherMemberName, owedToOther, owedFromOther, net }) => ({
      readerId:otherMemberId, name: otherMemberName, owedToOther, owedFromOther, net,
    })),
  };
}

export async function readBalances(db: DbClient, userId: number, challengeId?: number) {
  if (challengeId !== undefined) {
    const balance = await getBalances(db, challengeId, userId);
    return balance ? forDisplay(balance) : null;
  }
  const challenges = await getUserBalances(db, userId);
  return { ...summarizeBalances(challenges), challenges: challenges.map(forDisplay) };
}
