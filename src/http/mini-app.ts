import { reportSettings } from './group-reports';
import { readerSettings, saveSettings, publicProfile } from './mini-app-profiles';
import { libraryRoute, runLibrary } from './mini-app-library';
import type { DbClient } from '../core/db';
import type { TelegramJoinApi } from '../bot/join-notifications';
import { createOrUpdate, findById } from '../core/models/user';
import { runChallengeAction, type Action } from './mini-app-actions';
import { issueMiniAppSession, readMiniAppSession, verifyTelegramLaunch } from './mini-app-auth';
import { balanceRoute, readBalances } from './mini-app-balances';
import { challengeDetail, invitePreview, myChallenges, publicChallenges } from './mini-app-challenges';
import { loggingRoute, runLogging } from './mini-app-logging';
import { memberProgress, memberRoute } from './mini-app-members';
import { readingDayRoute, runReadingDays } from './mini-app-reading-days';
import { noticesRoute, runNotices } from './mini-app-notices';
import { statsRoute, runStats } from './mini-app-stats';

export interface MiniAppOptions {
  db: DbClient;
  botToken?: string;
  sessionSecret?: string;
  assets?: { fetch(request: Request): Promise<Response> };
  telegram?: TelegramJoinApi;
  botUsername?: string;
  miniAppUrl?: string;
  finalizedDays?: boolean;
}

const maxLaunchRequestBytes = 16 * 1024;
const maxFormRequestBytes = 64 * 1024;

export function isMiniAppPath(path: string): boolean {
  return path === '/app' || path.startsWith('/app/') || path === '/api' || path.startsWith('/api/');
}

function json(data: unknown, status = 200, allow?: string): Response {
  const headers = new Headers({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  if (allow) headers.set('Allow', allow);
  return Response.json(data, { status, headers });
}

async function readBody(request: Request, maxBytes: number): Promise<Record<string, unknown> | null> {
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
      if (total > maxBytes) {
        // Do not wait for an upstream request to finish streaming.
        void reader.cancel().catch(() => {});
        return null;
      }
      body += decoder.decode(value, { stream: true });
    }
    const data: unknown = JSON.parse(body + decoder.decode());
    return data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

function challengeAction(path: string, method: string): { action: Action; allow: string } | null {
  if (path === '/api/challenges' && method !== 'GET') return { action: { kind: 'create' }, allow: 'GET, POST' };
  const [, challenge, operation, subject, verb] = /^\/api\/challenges\/(\d+)\/(invites|commitments|join-requests|management|replace-book|participation)(?:\/(\d+)\/(decision|revoke))?$/.exec(path) ?? [];
  const challengeId = Number(challenge);
  if (!Number.isSafeInteger(challengeId) || challengeId <= 0) return null;
  if (subject !== undefined) {
    const id = Number(subject);
    if (!Number.isSafeInteger(id) || id < 1) return null;
    if (operation === 'invites' && verb === 'revoke') return { action: { kind: 'revoke', challengeId, inviteId: id }, allow: 'POST' };
    if (operation === 'join-requests' && verb === 'decision') return { action: { kind: 'decision', challengeId, membershipId: id }, allow: 'POST' };
    return null;
  }
  if (operation === 'join-requests') {
    return { action: { kind: method === 'GET' ? 'queue' : 'join', challengeId }, allow: 'GET, POST' };
  }
  if (operation === 'replace-book') return { action: { kind: 'replace', challengeId }, allow: 'POST' };
  if (operation === 'participation') return { action: { kind: 'participation', challengeId }, allow: 'POST' };
  if (operation === 'management') {
    return { action: { kind: method === 'PUT' ? 'edit' : 'activity', challengeId }, allow: 'PUT, POST' };
  }
  if (operation === 'invites') {
    return { action: { kind: method === 'GET' ? 'invites' : 'invite', challengeId }, allow: 'GET, POST' };
  }
  return { action: { kind: 'setup', challengeId }, allow: 'POST' };
}

export async function handleMiniAppRequest(request: Request, options: MiniAppOptions): Promise<Response> {
  const { pathname: path, searchParams } = new URL(request.url);
  if (path === '/app' || path.startsWith('/app/')) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
    }
    if (path === '/app') return new Response(null, { status: 308, headers: { Location: '/app/' } });
    return options.assets?.fetch(request) ?? new Response('Mini App assets are unavailable.', { status: 404 });
  }

  const challengeId = /^\/api\/challenges\/(\d+)$/.exec(path)?.[1];
  const challengeWrite = challengeAction(path, request.method);
  const logging = loggingRoute(path);
  const library = libraryRoute(path);
  const member = memberRoute(path);
  const balance = balanceRoute(path);
  const dayChallenge = readingDayRoute(path);
  const notices = noticesRoute(path);
  const stats = statsRoute(path);
  const profile = /^\/api\/readers\/([1-9]\d*)$/.exec(path);
  const reports = /^\/api\/challenges\/([1-9]\d*)\/reports$/.exec(path);
  const settings = path === '/api/me/settings';
  const isPost = path === '/api/session' || path === '/api/invites/preview';
  const isGet = path === '/api/me' || path === '/api/me/challenges' || path === '/api/challenges' || Boolean(challengeId || member || balance || stats || profile || reports || settings);
  if (!isPost && !isGet && !challengeWrite && !logging && !library && !dayChallenge && !notices) return json({ error: 'not_found' }, 404);
  const allow = library?.allow ?? logging?.allow ?? challengeWrite?.allow ?? notices?.allow
    ?? (reports ? 'GET, POST' : settings ? 'GET, PUT' : dayChallenge ? 'GET, POST' : challengeId ? 'GET, DELETE' : isPost ? 'POST' : 'GET');
  if (!allow.split(', ').includes(request.method)) return json({ error: 'method_not_allowed' }, 405, allow);

  const token = options.botToken?.trim();
  const secret = options.sessionSecret?.trim();
  if (!token || !secret) return json({ error: 'app_unavailable' }, 503);

  try {
    if (path === '/api/session') {
      const initData = (await readBody(request, maxLaunchRequestBytes))?.['initData'];
      const identity = typeof initData === 'string' ? await verifyTelegramLaunch(initData, token) : null;
      if (!identity) return json({ error: 'invalid_launch' }, 401);
      const user = await createOrUpdate(options.db, identity);
      await options.db.run('UPDATE users SET avatar=? WHERE id=? AND avatar IS NOT ?', [identity.avatar ?? null,user.id,identity.avatar ?? null]);
      return json({ token: await issueMiniAppSession(user.id, secret) });
    }

    const id = await readMiniAppSession(request.headers.get('Authorization'), secret);
    const user = id ? await findById(options.db, id) : null;
    if (!user) return json({ error: 'invalid_session' }, 401);

    if (reports) {
      const body = request.method==='POST' ? await readBody(request,maxFormRequestBytes) : null;
      if (request.method==='POST' && !body) return json({error:'invalid_field'},400);
      const bot = options.botUsername ?? (body?.['action']==='connect' ? (await options.telegram?.getMe())?.username : undefined);
      const result = await reportSettings(options.db,Number(reports[1]),user.id,body,bot);
      return json(result.data,result.status);
    }
    if (settings) {
      const result = request.method === 'GET' ? await readerSettings(options.db, user.id)
        : await saveSettings(options.db, user.id, await readBody(request, maxFormRequestBytes));
      return result ? json(result) : json({ error: 'invalid_field' }, 400);
    }
    if (profile) {
      const result = await publicProfile(options.db, user.id, Number(profile[1]));
      if (!result) return json({ error: 'not_found' }, 404);
      const botUsername = options.botUsername
        ?? (await options.telegram?.getMe().catch(() => undefined))?.username;
      return json({ ...result, botUsername });
    }

    if (library) {
      const body = request.method === 'GET' ? null : await readBody(request, maxFormRequestBytes);
      const result = await runLibrary(options.db, user.id, library, request.method, body, searchParams);
      return json(result.data, result.status);
    }

    if (logging) {
      const body = request.method === 'PUT' ? await readBody(request, maxFormRequestBytes) : null;
      const result = await runLogging(options.db, user.id, logging, request.method, body);
      return json(result.data, result.status);
    }

    if (member) {
      const page = searchParams.get('page') ?? '0';
      if (!/^\d+$/.test(page) || !Number.isSafeInteger(Number(page) * 8)) {
        return json({ error: 'invalid_page' }, 400);
      }
      const result = await memberProgress(options.db, user.id, member, Number(page));
      return result ? json(result) : json({ error: 'not_found' }, 404);
    }

    if (balance) {
      const result = await readBalances(options.db, user.id, balance.challengeId);
      return result ? json(result) : json({ error: 'not_found' }, 404);
    }
    if (dayChallenge) {
      const body = request.method === 'POST' ? await readBody(request, maxFormRequestBytes) : null;
      const result = await runReadingDays(options.db, dayChallenge, user.id, request.method, searchParams, body);
      return json(result.data, result.status);
    }
    if (notices) {
      const body = notices.kind === 'reminder' ? await readBody(request, maxFormRequestBytes) : null;
      const result = await runNotices(options.db, user.id, notices, searchParams, body);
      return json(result.data, result.status);
    }
    if (stats) {
      const result = await runStats(options.db, user.id, stats.challengeId, searchParams);
      return json(result.data, result.status);
    }

    if (challengeId !== undefined && request.method === 'DELETE') {
      const deleted = await options.db.run('DELETE FROM challenges WHERE id = ? AND owner_id = ?', [Number(challengeId), user.id]);
      return deleted.changes ? json({ status: 'deleted' }) : json({ error: 'not_found' }, 404);
    }

    if (challengeWrite) {
      const body = request.method === 'GET' ? null : await readBody(request, maxFormRequestBytes);
      const result = await runChallengeAction(challengeWrite.action, body, { ...options, actor: user });
      return json(result.data, result.status);
    }

    if (path === '/api/me/challenges') return json(await myChallenges(options.db, user.id));
    if (path === '/api/challenges') {
      const page = searchParams.get('page') ?? '0';
      if (!/^\d+$/.test(page) || !Number.isSafeInteger(Number(page))) {
        return json({ error: 'invalid_page' }, 400);
      }
      return json(await publicChallenges(options.db, user.id, Number(page)));
    }
    if (challengeId !== undefined) {
      const requestedId = Number(challengeId);
      const detail = Number.isSafeInteger(requestedId) && requestedId > 0
        ? await challengeDetail(options.db, requestedId, user.id)
        : null;
      return detail ? json(detail) : json({ error: 'not_found' }, 404);
    }
    if (path === '/api/invites/preview') {
      const input = (await readBody(request, maxLaunchRequestBytes))?.['token'];
      const inviteToken = typeof input === 'string' ? input.trim() : null;
      if (!inviteToken || inviteToken.length > 128) return json({ error: 'invalid_invite' }, 404);
      const result = await invitePreview(options.db, inviteToken, user.id);
      switch (result.status) {
        case 'ok': return json(result.details);
        case 'expired': return json({ error: 'expired_invite' }, 410);
        case 'max_uses_reached': return json({ error: 'exhausted_invite' }, 410);
        case 'closed': return json({ error: 'closed', reasons: ['This challenge has been archived.'] }, 409);
        default: return json({ error: 'invalid_invite' }, 404);
      }
    }

    return json({
      id: user.id,
      ...(await options.db.get('SELECT 1 FROM reader_preferences WHERE user_id=?', [user.id])
        ? { settings: await readerSettings(options.db, user.id) } : {}),
      firstName: user.first_name,
      lastName: user.last_name,
      username: user.username,
    });
  } catch {
    console.error('[Lanbeb Mini App] API request failed.');
    return json({ error: 'app_unavailable' }, 500);
  }
}
