import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import type { Transformer } from 'grammy';
import type { Chat, Message, User as TelegramUser } from 'grammy/types';
import { createBot } from '../src/bot/index';
import { createSqliteDb } from '../src/core/db-sqlite';
import type { DbClient } from '../src/core/db';
import { createOrResetPending, updateStatus } from '../src/core/models/membership';
import { createOrUpdate } from '../src/core/models/user';
import { addRules, createChallenge, createInviteLink } from '../src/core/services/challenge';
import type { User } from '../src/core/types';
import { handleMiniAppRequest } from '../src/http/mini-app';
import { issueMiniAppSession } from '../src/http/mini-app-auth';
import type { MiniAppChallengeDetails, MiniAppChallengeList, MiniAppPublicPage } from '../src/mini-app/contracts';
import { botInfo } from './fixtures/telegram';

const origin = 'https://lanbeb.example';
const sessionSecret = 'fixture-only-session-secret';

async function fixture(t: TestContext) {
  const db = createSqliteDb(':memory:');
  t.after(db.close);
  const [owner, member, pending, visitor] = await Promise.all(
    ['Owner', 'Member', 'Applicant', 'Visitor'].map((name, index) => createOrUpdate(db.client, {
      telegram_id: 500 + index,
      first_name: name,
    }))
  );
  assert.ok(owner && member && pending && visitor);
  const privateChallenge = await createChallenge(db.client, {
    ownerId: owner.id,
    name: 'Quiet reading group',
    description: 'Weekly reading group',
    startDate: '2026-01-01',
    gracePeriodDays: 2,
    penaltyBirr: 20,
  });
  await addRules(db.client, privateChallenge.id, [{ ruleType: 'min_books', params: { count: 2 } }]);
  const approved = await createOrResetPending(db.client, privateChallenge.id, member.id);
  await updateStatus(db.client, approved.id, 'approved');
  await createOrResetPending(db.client, privateChallenge.id, pending.id);
  const publicIds: number[] = [];
  for (let index = 1; index <= 7; index++) {
    const challenge = await createChallenge(db.client, {
      ownerId: owner.id,
      name: `Public challenge ${index}`,
      startDate: '2026-01-01',
      penaltyBirr: 10,
      visibility: 'public',
    });
    await db.client.run('UPDATE challenges SET created_at = ? WHERE id = ?', ['2026-01-01T00:00:00Z', challenge.id]);
    publicIds.push(challenge.id);
  }
  const endedId = publicIds.pop()!;
  await db.client.run("UPDATE challenges SET status = 'ended' WHERE id = ?", [endedId]);
  const valid = await createInviteLink(db.client, privateChallenge.id, owner.id, { maxUses: 1 });
  const expired = await createInviteLink(db.client, privateChallenge.id, owner.id, { expiresAt: '2000-01-01T00:00:00Z' });
  const exhausted = await createInviteLink(db.client, privateChallenge.id, owner.id, { maxUses: 0 });
  return { db: db.client, owner, member, pending, visitor, privateChallenge, publicIds, endedId, valid, expired, exhausted };
}

async function api(db: DbClient, path: string, user?: User, invite?: string) {
  const headers = new Headers();
  if (user) headers.set('Authorization', `Bearer ${await issueMiniAppSession(user.id, sessionSecret)}`);
  if (invite !== undefined) headers.set('Content-Type', 'application/json');
  return handleMiniAppRequest(new Request(origin + path, {
    headers,
    method: invite === undefined ? 'GET' : 'POST',
    body: invite === undefined ? undefined : JSON.stringify({ token: invite }),
  }), { db, botToken: 'fixture-bot', sessionSecret });
}

function chatViewer(db: DbClient, viewer: User) {
  const bot = createBot('fixture-bot', db, { botInfo, miniAppUrl: origin + '/app/' });
  const from: TelegramUser = { id: viewer.telegram_id, is_bot: false, first_name: viewer.first_name };
  const chat: Chat.PrivateChat = { id: from.id, first_name: from.first_name, type: 'private' };
  let sent: Message.TextMessage & { chat: Chat.PrivateChat; from: TelegramUser } | undefined;
  let id = 0;
  const transform = async (_previous: unknown, method: string, raw: unknown) => {
    if (method === 'answerCallbackQuery') return { ok: true, result: true };
    assert.ok(method === 'sendMessage' || method === 'editMessageText', method);
    const payload = raw as Pick<Message.TextMessage, 'text' | 'reply_markup'>;
    sent = { ...payload, chat, from: botInfo, message_id: ++id, date: 1 };
    return { ok: true, result: sent };
  };
  bot.api.config.use(transform as Transformer);
  function message() {
    assert.ok(sent);
    return sent;
  }
  function buttons() {
    return message().reply_markup?.inline_keyboard.flat() ?? [];
  }
  return {
    message,
    buttons,
    async start(payload?: string) {
      await bot.handleUpdate({
        update_id: ++id,
        message: { message_id: ++id, date: 1, chat, from, text: payload ? `/start ${payload}` : '/start',
          entities: [{ type: 'bot_command', offset: 0, length: 6 }] },
      });
    },
    async tap(data: string) {
      assert.ok(buttons().some((item) => 'callback_data' in item && item.callback_data === data));
      await bot.handleUpdate({
        update_id: ++id,
        callback_query: { id: String(id), chat_instance: 'fixture', from, message: message(), data },
      });
    },
    challengeIds(prefix: string) {
      return buttons().flatMap((item) => 'callback_data' in item && item.callback_data.startsWith(prefix)
        ? [Number(item.callback_data.slice(prefix.length))] : []);
    },
  };
}

test('lists preserve chat pagination and separate public discovery from personal membership', async (t) => {
  const f = await fixture(t);
  assert.equal((await api(f.db, '/api/me/challenges')).status, 401);
  assert.equal((await api(f.db, '/api/challenges', undefined)).status, 401);
  assert.equal((await api(f.db, '/api/challenges?page=-1', f.visitor)).status, 400);
  const sorted = [...f.publicIds].reverse();
  const first = await (await api(f.db, '/api/challenges', f.visitor)).json() as MiniAppPublicPage;
  assert.equal(first.page, 0);
  assert.equal(first.totalPages, 2);
  assert.deepEqual(first.challenges.map((item) => item.id), sorted.slice(0, 5));
  assert.ok(first.challenges.every((item) => item.role === 'visitor' && item.status === 'active'));
  const last = await (await api(f.db, '/api/challenges?page=80', f.visitor)).json() as MiniAppPublicPage;
  assert.equal(last.page, 1);
  assert.deepEqual(last.challenges.map((item) => item.id), sorted.slice(5));
  const visitorChat = chatViewer(f.db, f.visitor);
  await visitorChat.start();
  await visitorChat.tap('menu_browse_challenges');
  assert.deepEqual(visitorChat.challengeIds('join_view:'), first.challenges.map((item) => item.id));
  await visitorChat.tap('browse_page:1');
  assert.deepEqual(visitorChat.challengeIds('join_view:'), last.challenges.map((item) => item.id));

  for (const [viewer, expected] of [
    [f.owner, 'owner'], [f.member, 'member'], [f.pending, 'pending'], [f.visitor, undefined],
  ] as const) {
    const list = await (await api(f.db, '/api/me/challenges', viewer)).json() as MiniAppChallengeList;
    assert.equal(list.challenges.find((item) => item.id === f.privateChallenge.id)?.role, expected);
    const chat = chatViewer(f.db, viewer);
    await chat.start();
    await chat.tap('menu_my_challenges');
    assert.deepEqual(chat.challengeIds('challenge_view:'), list.challenges.map((item) => item.id));
    if (viewer.id === f.owner.id) {
      assert.ok(list.challenges.some((item) => item.id === f.endedId));
    }
  }
});

test('private details and invites enforce access without consuming a preview', async (t) => {
  const f = await fixture(t);
  const route = `/api/challenges/${f.privateChallenge.id}`;
  const preview = '/api/invites/preview';
  assert.equal((await api(f.db, route)).status, 401);
  assert.equal((await api(f.db, route, f.visitor)).status, 404);
  assert.equal((await api(f.db, `${route}?invite=${f.valid.token}`, f.visitor)).status, 404);
  assert.equal((await api(f.db, `/api/challenges/${f.endedId}`, f.visitor)).status, 404);
  assert.equal((await api(f.db, preview, undefined, f.valid.token)).status, 401);

  for (const [viewer, expected] of [[f.owner, 'owner'], [f.member, 'member'], [f.pending, 'pending']] as const) {
    const response = await api(f.db, route, viewer);
    assert.equal(response.status, 200);
    const detail = await response.json() as MiniAppChallengeDetails;
    assert.equal(detail.role, expected);
    assert.equal(detail.ownerName, 'Owner');
    assert.equal(detail.memberCount, 2);
    assert.equal(detail.description, 'Weekly reading group');
    assert.deepEqual(detail.rules, [{ type: 'min_books', params: '{"count":2}' }]);
    assert.equal(detail.pendingCount, expected === 'owner' ? 1 : 0);
    assert.equal(detail.needsInitialBooks, expected !== 'pending');
    assert.ok(!('telegram_id' in detail) && !('membership' in detail));
  }

  for (const [token, status, error] of [
    ['unknown-fixture', 404, 'invalid_invite'],
    [f.expired.token, 410, 'expired_invite'],
    [f.exhausted.token, 410, 'exhausted_invite'],
  ] as const) {
    const response = await api(f.db, preview, f.visitor, token);
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), { error });
  }
  const response = await api(f.db, preview, f.visitor, f.valid.token);
  assert.equal(response.status, 200);
  const detail = await response.json() as MiniAppChallengeDetails;
  assert.equal(detail.id, f.privateChallenge.id);
  assert.equal(detail.role, 'visitor');
  assert.ok(!('token' in detail));
  assert.equal((await f.db.get<{ uses: number }>('SELECT use_count AS uses FROM invite_links WHERE id = ?', [f.valid.id]))?.uses, 0);
  assert.equal((await api(f.db, route, f.visitor)).status, 404);
});

test('an existing chat invite opens the same app preview and still starts the chat join flow', async (t) => {
  const f = await fixture(t);
  const chat = chatViewer(f.db, f.visitor);
  await chat.start(`invite_${f.valid.token}`);
  assert.match(chat.message().text, /Quiet reading group/);
  const open = chat.buttons().find((item) => 'web_app' in item);
  assert.ok(open && 'web_app' in open);
  const url = new URL(open.web_app.url);
  assert.equal(url.search, '');
  const token = new URLSearchParams(url.hash.slice(1)).get('invite');
  assert.equal(token, f.valid.token);
  const preview = await api(f.db, '/api/invites/preview', f.visitor, token);
  assert.equal((await preview.json() as MiniAppChallengeDetails).name, f.privateChallenge.name);
  await chat.tap(`join_start:${f.privateChallenge.id}`);
  assert.match(chat.message().text, /Enter the title of the book/);
});
