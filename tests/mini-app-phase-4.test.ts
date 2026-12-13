import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { Chat, Message, User as TelegramUser } from 'grammy/types';
import type { Transformer } from 'grammy';
import { createBot } from '../src/bot/index';
import type { TelegramJoinApi } from '../src/bot/join-notifications';
import { createD1Db, type D1DatabaseLike, type DbClient } from '../src/core/db';
import { createSqliteDb } from '../src/core/db-sqlite';
import { getById as getChallenge } from '../src/core/models/challenge';
import { listByMembership, type CommitmentInput } from '../src/core/models/commitment';
import { findByChallengeAndUser } from '../src/core/models/membership';
import { createOrUpdate } from '../src/core/models/user';
import { createChallenge, createInviteLink, getChallengeRules } from '../src/core/services/challenge';
import { submitJoinRequest } from '../src/core/services/commitment';
import type { User } from '../src/core/types';
import { issueMiniAppSession } from '../src/http/mini-app-auth';
import { handleMiniAppRequest } from '../src/http/mini-app';
import type { MiniAppJoinRequest } from '../src/mini-app/contracts';
import { botInfo } from './fixtures/telegram';

const origin = 'https://lanbeb.example';
const secret = 'fixture-only-session-secret';
const challengeForm = {
  name: 'Reading Circle',
  penaltyBirr: 30,
  startDate: '2026-02-12',
  gracePeriodDays: 2,
  visibility: 'private',
  minBooks: 2,
  minPages: 15,
};
const books: CommitmentInput[] = [
  { bookTitle: 'First book', bookAuthor: 'Some author', totalPages: 180, pagesPerDay: 9 },
  { bookTitle: 'Second book', bookAuthor: null, totalPages: 100, pagesPerDay: 6 },
];

function chatViewer(db: DbClient, user: User, record: (chatId: number, text: string) => void) {
  const bot = createBot('fixture-bot', db, { botInfo });
  const from: TelegramUser = { id: user.telegram_id, is_bot: false, first_name: user.first_name };
  const chat: Chat.PrivateChat = { id: from.id, first_name: from.first_name, type: 'private' };
  let last: (Message.TextMessage & { from: TelegramUser; chat: Chat.PrivateChat }) | undefined;
  let updateId = 0;
  const transform = async (_previous: unknown, method: string, raw: unknown) => {
    if (method === 'answerCallbackQuery') return { ok: true, result: true };
    assert.ok(method === 'sendMessage' || method === 'editMessageText', method);
    const { chat_id, text, reply_markup } = raw as Pick<Message.TextMessage, 'text' | 'reply_markup'> & { chat_id: number };
    if (method === 'sendMessage') record(chat_id, text);
    const message = { text, reply_markup, chat, from: botInfo, message_id: ++updateId, date: 1 };
    if (chat_id === from.id) last = message;
    return { ok: true, result: message };
  };
  bot.api.config.use(transform as Transformer);
  return {
    async say(text: string) {
      await bot.handleUpdate({
        update_id: ++updateId,
        message: { message_id: updateId, date: 1, chat, from, text,
          entities: text.startsWith('/start') ? [{ type: 'bot_command', offset: 0, length: 6 }] : undefined },
      });
    },
    async tap(data: string) {
      assert.ok(last, data);
      assert.ok(last.reply_markup?.inline_keyboard.flat().some(
        (item) => 'callback_data' in item && item.callback_data === data
      ), data);
      await bot.handleUpdate({
        update_id: ++updateId,
        callback_query: { id: String(updateId), chat_instance: 'fixture', from, message: last, data },
      });
    },
  };
}

async function exercise(db: DbClient) {
  const [owner, chatOwner, chatReader, appReader, racingReader, otherReader] = await Promise.all(
    ['Owner', 'Chat owner', 'Chat reader', 'App reader', 'Race reader', 'Other reader'].map(
      (first_name, index) => createOrUpdate(db, { telegram_id: 700 + index, first_name })
    )
  );
  assert.ok(owner && chatOwner && chatReader && appReader && racingReader && otherReader);
  const messages: Array<{ to: number; text: string }> = [];
  const record = (to: number, text: string) => { messages.push({ to, text }); };
  const telegram: TelegramJoinApi = {
    async getMe() { return botInfo; },
    async sendMessage(chatId, text) {
      record(Number(chatId), text);
      return {
        message_id: 1, date: 1, text,
        chat: { type: 'private', id: Number(chatId), first_name: 'Fixture' },
      };
    },
  };
  async function api(user: User, path: string, body?: unknown) {
    return handleMiniAppRequest(new Request(origin + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Authorization: `Bearer ${await issueMiniAppSession(user.id, secret)}`,
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }), { db, botToken: 'fixture-bot', sessionSecret: secret, telegram, botUsername: botInfo.username });
  }
  const count = async (table: 'challenges' | 'memberships' | 'challenge_rules') =>
    (await db.get<{ count: number }>(`SELECT COUNT(*) AS count FROM ${table}`))?.count;

  for (const invalid of [{ penaltyBirr: 0 }, { startDate: '2026-02-30' }, { minBooks: 51 }]) {
    assert.equal((await api(owner, '/api/challenges', { ...challengeForm, ...invalid })).status, 400);
  }
  assert.deepEqual(await Promise.all([count('challenges'), count('memberships'), count('challenge_rules')]), [0, 0, 0]);
  await assert.rejects(createChallenge(db, { ...challengeForm, ownerId: owner.id, visibility: 'private' }, [
    { ruleType: null as unknown as string, params: {} },
  ]));
  assert.deepEqual(await Promise.all([count('challenges'), count('memberships'), count('challenge_rules')]), [0, 0, 0]);

  const created = await api(owner, '/api/challenges', challengeForm);
  assert.equal(created.status, 201);
  const { challengeId } = await created.json() as { challengeId: number };
  const creator = chatViewer(db, chatOwner, record);
  await creator.say('/start');
  await creator.tap('menu_create_challenge');
  await creator.say(challengeForm.name);
  await creator.say('30');
  await creator.say(challengeForm.startDate);
  await creator.say('2');
  await creator.tap('create_vis:private');
  await creator.tap('create_rule_books');
  await creator.say('2');
  await creator.tap('create_rule_pages');
  await creator.say('15');
  await creator.tap('create_rules_done');
  await creator.tap('create_confirm');
  const viaChat = await db.get<{ id: number }>('SELECT id FROM challenges WHERE owner_id = ?', [chatOwner.id]);
  assert.ok(viaChat);
  const settings = async (id: number) => {
    const item = await getChallenge(db, id);
    assert.ok(item);
    const rules = await getChallengeRules(db, id);
    return [
      item.name, item.penalty_birr, item.start_date, item.grace_period_days, item.visibility,
      rules.map(({ rule_type, params }) => [rule_type, params]),
      (await findByChallengeAndUser(db, id, item.owner_id))?.status,
    ];
  };
  assert.deepEqual(await settings(challengeId), await settings(viaChat.id));

  const prefix = `/api/challenges/${challengeId}`;
  const queuePath = `${prefix}/join-requests`;
  assert.equal((await api(chatReader, queuePath)).status, 404);
  assert.equal((await api(chatReader, `${prefix}/invites`, {})).status, 404);
  const inviteResult = await api(owner, `${prefix}/invites`, {});
  assert.equal(inviteResult.status, 201);
  const { inviteUrl } = await inviteResult.json() as { inviteUrl: string };
  const deepLink = new URL(inviteUrl).searchParams.get('start');
  assert.match(inviteUrl, /^https:\/\/t\.me\/lanbeb_fixture_bot\?start=invite_/);
  assert.ok(deepLink);
  const inviteToken = deepLink.slice('invite_'.length);
  const uses = async (token = inviteToken) => (await db.get<{ use_count: number }>(
    'SELECT use_count FROM invite_links WHERE token = ?', [token]
  ))?.use_count;
  assert.equal((await api(appReader, queuePath, { books })).status, 404);
  assert.equal((await api(appReader, queuePath, { books: books.slice(0, 1), inviteToken })).status, 400);
  assert.equal(await uses(), 0);
  assert.equal(await findByChallengeAndUser(db, challengeId, appReader.id), null);

  const failureDb: DbClient = {
    ...db,
    batch: (statements) => db.batch([...statements, {
      sql: "INSERT INTO memberships (challenge_id, user_id, status, created_at) VALUES (?, ?, 'invalid', ?)",
      params: [challengeId, appReader.id, '2026-01-01T00:00:00Z'],
    }]),
  };
  await assert.rejects(submitJoinRequest(failureDb, challengeId, appReader.id, books, inviteToken));
  assert.equal(await uses(), 0);
  assert.equal(await findByChallengeAndUser(db, challengeId, appReader.id), null);

  const readerChat = chatViewer(db, chatReader, record);
  await readerChat.say('/start ' + deepLink);
  await readerChat.tap(`join_start:${challengeId}`);
  for (const [index, book] of books.entries()) {
    if (index > 0) await readerChat.tap('join_add_book');
    await readerChat.say(book.bookTitle);
    if (book.bookAuthor) await readerChat.say(book.bookAuthor);
    else await readerChat.tap('join_skip_author');
    await readerChat.say(String(book.totalPages));
    await readerChat.say(String(book.pagesPerDay));
  }
  await readerChat.tap('join_submit');
  const chatRequest = await findByChallengeAndUser(db, challengeId, chatReader.id);
  assert.ok(chatRequest);
  const queue = await (await api(owner, queuePath)).json() as { requests: MiniAppJoinRequest[] };
  assert.deepEqual(queue.requests, [{ id: chatRequest.id, name: 'Chat reader', username: null, books }]);
  assert.equal((await api(owner, `/api/challenges/${viaChat.id}/join-requests/${chatRequest.id}/decision`, { decision: 'approved' })).status, 404);
  assert.equal((await api(owner, `${queuePath}/${chatRequest.id}/decision`, { decision: 'approved' })).status, 200);
  assert.equal((await findByChallengeAndUser(db, challengeId, chatReader.id))?.status, 'approved');
  assert.equal(messages.filter(({ to, text }) => to === chatReader.telegram_id && /Approved!/.test(text)).length, 1);

  const concurrent = await Promise.all([
    api(appReader, queuePath, { books, inviteToken }),
    api(appReader, queuePath, { books, inviteToken }),
  ]);
  assert.deepEqual(concurrent.map(({ status }) => status).sort(), [201, 409]);
  const appRequest = await findByChallengeAndUser(db, challengeId, appReader.id);
  assert.ok(appRequest);
  assert.equal((await listByMembership(db, appRequest.id)).length, 2);
  assert.equal(await uses(), 2);
  assert.equal(messages.filter(({ to, text }) =>
    to === owner.telegram_id && /Join Request/.test(text) && /App reader/.test(text)
  ).length, 1);

  const ownerChat = chatViewer(db, owner, record);
  async function openQueue() {
    await ownerChat.say('/start');
    await ownerChat.tap('menu_my_challenges');
    await ownerChat.tap(`challenge_view:${challengeId}`);
    await ownerChat.tap(`join_pending_list:${challengeId}`);
  }
  await openQueue();
  await ownerChat.tap(`join_reject:${appRequest.id}`);
  assert.equal((await findByChallengeAndUser(db, challengeId, appReader.id))?.status, 'rejected');
  assert.equal(messages.filter(({ to, text }) => to === appReader.telegram_id && /declined/.test(text)).length, 1);
  const newBooks = books.map((book) => ({ ...book, bookTitle: 'New ' + book.bookTitle }));
  assert.equal((await api(appReader, queuePath, { books: newBooks, inviteToken })).status, 201);
  assert.equal((await findByChallengeAndUser(db, challengeId, appReader.id))?.id, appRequest.id);
  assert.deepEqual((await listByMembership(db, appRequest.id)).map((book) => book.book_title), newBooks.map((book) => book.bookTitle));

  const limited = await createInviteLink(db, challengeId, owner.id, { maxUses: 1 });
  const limitedRace = await Promise.all([
    api(racingReader, queuePath, { books, inviteToken: limited.token }),
    api(otherReader, queuePath, { books, inviteToken: limited.token }),
  ]);
  assert.deepEqual(limitedRace.map(({ status }) => status).sort(), [201, 410]);
  assert.equal(await uses(limited.token), 1);
  const winner = limitedRace[0]?.status === 201 ? racingReader : otherReader;
  const winnerRequest = await findByChallengeAndUser(db, challengeId, winner.id);
  assert.ok(winnerRequest);
  await openQueue();
  const decisions = await Promise.all([
    api(owner, `${queuePath}/${winnerRequest.id}/decision`, { decision: 'approved' }),
    ownerChat.tap(`join_reject:${winnerRequest.id}`),
  ]);
  const state = (await findByChallengeAndUser(db, challengeId, winner.id))?.status;
  assert.equal(decisions[0].status, state === 'approved' ? 200 : 409);
  const winnerMessages = messages.filter(({ to, text }) =>
    to === winner.telegram_id && /Approved!|declined/.test(text)
  );
  assert.equal(winnerMessages.length, 1);
  assert.match(winnerMessages[0]!.text, state === 'approved' ? /Approved!/ : /declined/);

  const setup = await Promise.all([
    api(owner, `${prefix}/commitments`, { books }),
    api(owner, `${prefix}/commitments`, { books }),
  ]);
  assert.deepEqual(setup.map(({ status }) => status).sort(), [201, 409]);
  const ownerMember = await findByChallengeAndUser(db, challengeId, owner.id);
  assert.ok(ownerMember);
  assert.equal((await listByMembership(db, ownerMember.id)).length, 2);
}

test('Phase 4 chat/app parity, atomic saves and races on SQLite', async (t) => {
  const sqlite = createSqliteDb(':memory:');
  t.after(sqlite.close);
  await exercise(sqlite.client);
});

test('Phase 4 chat/app parity, atomic saves and races on local D1', {
  skip: process.env['LANBEB_TEST_D1'] !== '1',
}, async (t: TestContext) => {
  const { getPlatformProxy } = await import('wrangler');
  const dir = await mkdtemp(join(tmpdir(), 'lanbeb-phase4-d1-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const config = join(dir, 'wrangler.json');
  await writeFile(config, JSON.stringify({
    name: 'lanbeb-phase4',
    compatibility_date: '2025-12-01',
    d1_databases: [{ binding: 'DB', database_name: 'lanbeb-phase4', database_id: '00000000-0000-4000-8000-000000000004' }],
  }));
  const harness = await getPlatformProxy<{ DB: D1DatabaseLike }>({ configPath: config, persist: false, remoteBindings: false });
  t.after(() => harness.dispose());
  const db = createD1Db(harness.env.DB);
  const schema = await readFile(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8');
  await db.batch(schema.replace(/^--.*$/gm, '').split(';').map((sql) => sql.trim()).filter(Boolean).map((sql) => ({ sql })));
  await exercise(db);
});
