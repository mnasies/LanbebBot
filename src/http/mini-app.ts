import type { DbClient } from '../core/db';
import { createOrUpdate, findById } from '../core/models/user';
import type { MiniAppAccount, MiniAppError, MiniAppSession } from '../mini-app/contracts';
import { issueMiniAppSession, readMiniAppSession, verifyTelegramLaunch } from './mini-app-auth';

export interface MiniAppOptions {
  db: DbClient;
  botToken?: string;
  sessionSecret?: string;
  assets?: { fetch(request: Request): Promise<Response> };
}

const maxSessionRequestBytes = 16 * 1024;

export function isMiniAppPath(path: string): boolean {
  return path === '/app' || path.startsWith('/app/') || path === '/api' || path.startsWith('/api/');
}

function json(data: MiniAppSession | MiniAppAccount | MiniAppError, status = 200, allow?: string): Response {
  const headers = new Headers({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  if (allow) headers.set('Allow', allow);
  return Response.json(data, { status, headers });
}

async function readInitData(request: Request): Promise<string | null> {
  const type = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
  if (type !== 'application/json' || !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let body = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxSessionRequestBytes) {
        // Do not wait for an upstream request to finish streaming.
        void reader.cancel().catch(() => {});
        return null;
      }
      body += decoder.decode(value, { stream: true });
    }
    const data = JSON.parse(body + decoder.decode()) as { initData?: unknown } | null;
    return typeof data?.initData === 'string' ? data.initData : null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function handleMiniAppRequest(request: Request, options: MiniAppOptions): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (path === '/app' || path.startsWith('/app/')) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
    }
    if (path === '/app') return new Response(null, { status: 308, headers: { Location: '/app/' } });
    return options.assets?.fetch(request) ?? new Response('Mini App assets are unavailable.', { status: 404 });
  }

  if (path !== '/api/session' && path !== '/api/me') return json({ error: 'not_found' }, 404);
  const method = path === '/api/session' ? 'POST' : 'GET';
  if (request.method !== method) return json({ error: 'method_not_allowed' }, 405, method);

  const token = options.botToken?.trim();
  const secret = options.sessionSecret?.trim();
  if (!token || !secret) return json({ error: 'app_unavailable' }, 503);

  try {
    if (path === '/api/session') {
      const initData = await readInitData(request);
      const identity = initData ? await verifyTelegramLaunch(initData, token) : null;
      if (!identity) return json({ error: 'invalid_launch' }, 401);
      const user = await createOrUpdate(options.db, identity);
      return json({ token: await issueMiniAppSession(user.id, secret) });
    }

    const id = await readMiniAppSession(request.headers.get('Authorization'), secret);
    const user = id ? await findById(options.db, id) : null;
    if (!user) return json({ error: 'invalid_session' }, 401);
    return json({
      id: user.id,
      firstName: user.first_name,
      lastName: user.last_name,
      username: user.username,
    });
  } catch {
    console.error('[Lanbeb Mini App] API request failed.');
    return json({ error: 'app_unavailable' }, 500);
  }
}
