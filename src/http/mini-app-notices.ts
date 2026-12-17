import type { DbClient } from '../core/db';
import { listNotices, readNotice, setReminderHour } from '../core/services/mini-app-notices';

export function noticesRoute(path: string) {
  if (path === '/api/me/notices') return { kind: 'inbox', allow: 'GET' } as const;
  if (path === '/api/me/reminder') return { kind: 'reminder', allow: 'PUT' } as const;
  const id = Number(/^\/api\/me\/notices\/(\d+)$/.exec(path)?.[1]);
  return Number.isSafeInteger(id) && id > 0 ? { kind: 'notice', allow: 'PUT', id } as const : null;
}

export async function runNotices(
  db: DbClient, userId: number, route: NonNullable<ReturnType<typeof noticesRoute>>,
  params: URLSearchParams, body: Record<string, unknown> | null,
) {
  const invalid = { status: 400, data: { error: 'invalid_field' } };
  if (route.kind === 'inbox') {
    const raw = params.get('before');
    const before = raw === null ? undefined : Number(raw);
    if (raw !== null && (!/^\d+$/.test(raw) || !Number.isSafeInteger(before) || Number(raw) < 1)) return invalid;
    return { status: 200, data: await listNotices(db, userId, before) };
  }
  if (route.kind === 'notice') {
    const result = await readNotice(db, userId, route.id);
    return result ? { status: 200, data: { status: 'read' } } : { status: 404, data: { error: 'not_found' } };
  }
  const hour = body?.['hour'];
  if (hour !== null && (typeof hour !== 'number' || !Number.isInteger(hour) || hour < 0 || hour > 23)) return invalid;
  await setReminderHour(db, userId, hour);
  return { status: 200, data: { status: 'saved' } };
}
