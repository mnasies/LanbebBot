import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import type { Transformer } from 'grammy';
import { createBot } from '../src/bot/index';
import type { D1DatabaseLike } from '../src/core/db';
import { createSqliteDb } from '../src/core/db-sqlite';
import { findByTelegramId } from '../src/core/models/user';
import { handleMiniAppRequest } from '../src/http/mini-app';
import type { MiniAppAccount, MiniAppSession } from '../src/mini-app/contracts';
import worker from '../src/worker';
import { botInfo } from './fixtures/telegram';

const botToken = 'fixture-bot';
const sessionSecret = 'fixture-only-session-secret';
const appUrl = 'https://lanbeb.example/app/';
const reader = { id: 4_100_000_001, is_bot: false, first_name: 'ሚና & Readers', username: 'mina' };

function signedLaunch(time: number, user = reader, token = botToken): string {
  const fields = [
    ['auth_date', String(time)],
    ['query_id', 'test-launch'],
    ['signature', 'fixture-third-party-field'],
    ['user', JSON.stringify(user)],
  ];
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = createHmac('sha256', secret).update(fields.map(([key, value]) => `${key}=${value}`).join('\n')).digest('hex');
  return new URLSearchParams([['hash', hash], ...fields.reverse()]).toString();
}

function exchange(initData: string): Request {
  return new Request('https://lanbeb.example/api/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ initData }),
  });
}

function account(token?: string): Request {
  return new Request('https://lanbeb.example/api/me', {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

test('Mini App sign-in shares the existing Telegram account and expires in one hour', async (t) => {
  const db = createSqliteDb(':memory:');
  t.after(db.close);
  const now = new Date('2026-01-15T20:00:00Z');
  t.mock.timers.enable({ apis: ['Date'], now });
  const options = { db: db.client, botToken, sessionSecret };
  const launch = signedLaunch(Math.floor(now.getTime() / 1000));
  const responses = await Promise.all([
    handleMiniAppRequest(exchange(launch), options),
    handleMiniAppRequest(exchange(launch), options),
  ]);
  const saved = await findByTelegramId(db.client, reader.id);
  assert.ok(saved);
  assert.equal((await db.client.get<{ count: number }>('SELECT COUNT(*) AS count FROM users'))?.count, 1);

  const tokens: string[] = [];
  for (const response of responses) {
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    const { token } = await response.json() as MiniAppSession;
    tokens.push(token);
    const profile = await handleMiniAppRequest(account(token), options);
    assert.equal(profile.status, 200);
    assert.deepEqual(await profile.json(), {
      id: saved.id, firstName: reader.first_name, lastName: null, username: reader.username,
    });
  }

  const reopen = signedLaunch(Math.floor(now.getTime() / 1000), { ...reader, first_name: 'Mina' });
  const reopened = await handleMiniAppRequest(exchange(reopen), options);
  const reopenedSession = await reopened.json() as MiniAppSession;
  const profile = await handleMiniAppRequest(account(reopenedSession.token), options);
  assert.equal((await profile.json() as MiniAppAccount).id, saved.id);
  assert.equal((await findByTelegramId(db.client, reader.id))?.created_at, saved.created_at);

  t.mock.timers.tick(60 * 60 * 1000);
  const expired = await handleMiniAppRequest(account(tokens[0]), options);
  assert.equal(expired.status, 401);
});

test('Mini App API rejects invalid launches and enforces its route and session requirements', async (t) => {
  const db = createSqliteDb(':memory:');
  t.after(db.close);
  const timestamp = Math.floor(Date.now() / 1000);
  const options = { db: db.client, botToken, sessionSecret };
  const signed = signedLaunch(timestamp);
  for (const data of [
    '',
    signedLaunch(timestamp, reader, 'different-fixture-bot'),
    signedLaunch(timestamp - 301),
    signedLaunch(timestamp + 60),
    `${signed}&auth_date=${timestamp}`,
    'x'.repeat(20_000),
  ]) {
    const response = await handleMiniAppRequest(exchange(data), options);
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: 'invalid_launch' });
  }
  assert.equal(await findByTelegramId(db.client, reader.id), null);

  for (const session of [undefined, 'bad.mock-session']) {
    const response = await handleMiniAppRequest(account(session), options);
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: 'invalid_session' });
  }
  const unavailable = await handleMiniAppRequest(exchange(signed), { db: db.client, botToken });
  assert.equal(unavailable.status, 503);
  const wrongMethod = await handleMiniAppRequest(new Request('https://lanbeb.example/api/session'), options);
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.get('Allow'), 'POST');
});

test('Worker reserves Mini App routes and keeps health and the existing webhook path', async () => {
  const db: D1DatabaseLike = {
    prepare() { throw new Error('Unexpected database use'); },
    async batch() { throw new Error('Unexpected database use'); },
  };
  const env = {
    DB: db,
    BOT_TOKEN: botToken,
    WEBHOOK_SECRET: 'fixture-webhook',
    BOT_INFO: JSON.stringify(botInfo),
    MINI_APP_ENABLED: 'true',
    MINI_APP_SESSION_SECRET: sessionSecret,
    ASSETS: {
      async fetch(request: Request) {
        return new Response(`asset ${new URL(request.url).pathname}`);
      },
    },
  };
  const health = await worker.fetch(new Request('https://lanbeb.example/health'), env);
  assert.equal(await health.text(), 'Lanbeb Bot Worker OK');
  const index = await worker.fetch(new Request(appUrl), env);
  assert.equal(await index.text(), 'asset /app/');
  const redirect = await worker.fetch(new Request('https://lanbeb.example/app'), env);
  assert.equal(redirect.status, 308);
  assert.equal(redirect.headers.get('Location'), '/app/');
  const unknown = await worker.fetch(new Request('https://lanbeb.example/api/missing', { method: 'POST' }), env);
  assert.equal(unknown.status, 404);
  assert.deepEqual(await unknown.json(), { error: 'not_found' });

  const webhook = await worker.fetch(new Request('https://lanbeb.example/previous-webhook', {
    method: 'POST',
    headers: { 'X-Telegram-Bot-Api-Secret-Token': env.WEBHOOK_SECRET },
    body: JSON.stringify({ update_id: 1 }),
  }), env);
  assert.equal(webhook.status, 200);

  const disabled = { ...env, MINI_APP_ENABLED: 'false' };
  assert.equal((await worker.fetch(new Request(appUrl), disabled)).status, 404);
  const unavailable = await worker.fetch(exchange(''), disabled);
  assert.equal(unavailable.status, 503);
  assert.deepEqual(await unavailable.json(), { error: 'app_unavailable' });
  assert.equal((await worker.fetch(new Request('https://lanbeb.example/health'), disabled)).status, 200);
  assert.equal((await worker.fetch(new Request('https://lanbeb.example/previous-webhook', {
    method: 'POST',
    headers: { 'X-Telegram-Bot-Api-Secret-Token': env.WEBHOOK_SECRET },
    body: JSON.stringify({ update_id: 2 }),
  }), disabled)).status, 200);
});

test('app-enabled chat keeps only launch and quick logging controls', async (t) => {
  const db = createSqliteDb(':memory:');
  t.after(db.close);
  const menu = async (miniAppUrl?: string, chatType: 'private' | 'group' = 'private') => {
    const bot = createBot(botToken, db.client, { botInfo, miniAppUrl });
    let sent: { reply_markup?: { inline_keyboard: unknown[][] } } | undefined;
    const transform = async (_previous: unknown, method: string, payload: unknown) => {
      assert.equal(method, 'sendMessage');
      sent = payload as typeof sent;
      return { ok: true, result: { message_id: 1 } };
    };
    bot.api.config.use(transform as Transformer);
    await bot.handleUpdate({
      update_id: 1,
      message: {
        message_id: 1,
        date: 1,
        chat: chatType === 'private'
          ? { id: reader.id, type: 'private', first_name: reader.first_name }
          : { id: -1, type: 'group', title: 'Fixture group' },
        from: reader,
        text: '/start',
        entities: [{ type: 'bot_command', offset: 0, length: 6 }],
      },
    });
    assert.ok(sent?.reply_markup);
    return sent.reply_markup.inline_keyboard;
  };

  const chatMenu = await menu();
  const withApp = await menu(appUrl);
  assert.deepEqual(withApp[0], [{ text: 'Open Lanbeb', web_app: { url: appUrl } }]);
  assert.deepEqual(withApp.slice(1), [[{ text: 'Log reading', callback_data: 'menu_log_reading' }]]);
  assert.deepEqual(await menu(appUrl, 'group'), [[{ text: 'Open bot', url: `https://t.me/${botInfo.username}` }]]);
  assert.deepEqual(await menu('http://lanbeb.example/app/'), chatMenu);

  const existing = await findByTelegramId(db.client, reader.id);
  assert.ok(existing);
  const options = { db: db.client, botToken, sessionSecret };
  const response = await handleMiniAppRequest(
    exchange(signedLaunch(Math.floor(Date.now() / 1000))), options
  );
  assert.equal(response.status, 200);
  const { token } = await response.json() as MiniAppSession;
  const profile = await handleMiniAppRequest(account(token), options);
  assert.equal((await profile.json() as MiniAppAccount).id, existing.id);
});
