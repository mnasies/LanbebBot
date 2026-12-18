import type { DbClient } from '../core/db';
import { readReadingStats } from '../core/services/reading-stats';

export function statsRoute(path: string): { challengeId: number | null } | null {
  if (path === '/api/me/stats') return { challengeId: null };
  const id = Number(/^\/api\/challenges\/(\d+)\/stats$/.exec(path)?.[1]);
  return Number.isSafeInteger(id) && id > 0 ? { challengeId: id } : null;
}

export async function runStats(db: DbClient, userId: number, challengeId: number | null, params: URLSearchParams) {
  const weeks = params.get('weeks') ?? '12';
  const view = params.get('source') ?? 'all';
  const source = view === 'all' || view === 'personal' ? view : Number(view);
  if ((weeks !== '12' && weeks !== '26' && weeks !== '52')
    || (typeof source === 'number' && (!/^\d+$/.test(view) || !Number.isSafeInteger(source) || source < 1))) {
    return { status: 400, data: { error: 'invalid_field' } };
  }
  const data = await readReadingStats(db, userId, challengeId === null
    ? { kind: 'personal', source } : { kind: 'group', challengeId }, Number(weeks) as 12 | 26 | 52);
  return data ? { status: 200, data } : { status: 404, data: { error: 'not_found' } };
}
