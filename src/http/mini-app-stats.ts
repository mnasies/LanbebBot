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
  if (!data) return { status: 404, data: { error: 'not_found' } };
  if (challengeId === null) return { status: 200, data };
  const members = await db.all<{ readerId:number; name: string; pages: number; owner: number; activeDays: number; lastRead: string | null }>(
    `SELECT u.id readerId, COALESCE(NULLIF(p.display_name,''),trim(u.first_name || ' ' || COALESCE(u.last_name,''))) name,
        COALESCE(SUM(l.pages_read),0) pages, c.owner_id=? owner,
        COUNT(DISTINCT CASE WHEN l.pages_read>0 THEN l.log_date END) activeDays,
        MAX(CASE WHEN l.pages_read>0 THEN l.log_date END) lastRead
      FROM memberships m JOIN challenges c ON c.id=m.challenge_id JOIN users u ON u.id=m.user_id
      LEFT JOIN reader_preferences p ON p.user_id=u.id
      LEFT JOIN reading_logs l ON l.membership_id=m.id AND l.log_date BETWEEN ? AND ?
      WHERE m.challenge_id=? AND m.status='approved'
        AND EXISTS (SELECT 1 FROM memberships viewer WHERE viewer.challenge_id=c.id AND viewer.user_id=? AND viewer.status='approved')
      GROUP BY m.id ORDER BY pages DESC, name COLLATE NOCASE, m.id`,
    [userId, data.firstDay, data.today, challengeId, userId]);
  return { status: 200, data: { ...data, members: members.map(({ readerId, name, pages, owner, activeDays, lastRead }) =>
    owner ? { readerId, name, pages, activeDays, lastRead } : { readerId, name, pages }) } };
}
