import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import Database from 'better-sqlite3';
import type { Transformer } from 'grammy';
import type { Chat, Message, User } from 'grammy/types';
import { createBot, type CreateBotOptions } from '../src/bot/index';
import { todayEAT } from '../src/core/date';
import { createD1Db, type D1DatabaseLike, type DbClient } from '../src/core/db';
import { createSqliteDb } from '../src/core/db-sqlite';
import { listByMembership } from '../src/core/models/commitment';
import { findByChallengeAndUser } from '../src/core/models/membership';
import { getByKey } from '../src/core/models/reading-log';
import { findByTelegramId } from '../src/core/models/user';
import { getBalances, getMissedDays, getUserBalances } from '../src/core/services/balance';
import { createChallenge, getChallengeRules } from '../src/core/services/challenge';
import type { Challenge, InviteLink } from '../src/core/types';

const now = new Date('2026-01-15T20:59:00Z');
const midnight = new Date('2026-01-15T21:00:00Z');
const day = '2026-01-15';
const owner = 1001;
const applicant = 1002;
const otherMember = 1003;
const pendingApplicant = 1004;
const unrelated = 1005;
const rejectedApplicant = 1006;
const botInfo: NonNullable<CreateBotOptions['botInfo']> = {
  id: 9001,
  is_bot: true,
  first_name: 'Lanbeb',
  username: 'lanbeb_fixture_bot',
  can_join_groups: true,
  can_read_all_group_messages: false,
  supports_inline_queries: false,
  supports_guest_queries: false,
  needs_inline_query_location: false,
  can_connect_to_business: false,
  has_main_web_app: false,
  has_topics_enabled: false,
  has_topic_sidebar: false,
  allows_users_to_create_topics: false,
  can_manage_bots: false,
  supports_join_request_queries: false,
};

type PrivateTextMessage = Message.TextMessage & { chat: Chat.PrivateChat; from: User };

function mockTelegram(db: DbClient) {
  const bot = createBot('fixture-token', db, { botInfo });
  const messages = new Map<number, PrivateTextMessage>();
  let sequence = 0;

  const sender = (id: number) => ({
    id,
    is_bot: false,
    first_name: `Reader ${id}`,
  });
  const chat = (id: number) => ({
    id,
    type: 'private' as const,
    first_name: sender(id).first_name,
  });
  const messageFor = (id: number) => {
    const message = messages.get(id);
    assert.ok(message, `No bot message for fixture reader ${id}`);
    return message;
  };

  const transform = async (_previous: unknown, method: string, payload: unknown) => {
    if (method === 'answerCallbackQuery') return { ok: true, result: true };
    assert.ok(method === 'sendMessage' || method === 'editMessageText', method);
    const { chat_id, message_id, text, reply_markup } = payload as {
      chat_id: number;
      message_id?: number;
      text: string;
      reply_markup?: Message.TextMessage['reply_markup'];
    };
    const message: PrivateTextMessage = {
      message_id: message_id ?? ++sequence,
      date: Math.floor(Date.now() / 1_000),
      from: botInfo,
      chat: chat(chat_id),
      text,
      reply_markup,
    };
    messages.set(chat_id, message);
    return { ok: true, result: message };
  };
  bot.api.config.use(transform as Transformer);

  async function send(id: number, text: string) {
    const message: PrivateTextMessage = {
      message_id: ++sequence,
      date: Math.floor(Date.now() / 1_000),
      from: sender(id),
      chat: chat(id),
      text,
    };
    if (text === '/start' || text.startsWith('/start ')) {
      message.entities = [{ type: 'bot_command', offset: 0, length: 6 }];
    }
    await bot.handleUpdate({ update_id: ++sequence, message });
  }

  async function tap(id: number, action: string) {
    const message = messageFor(id);
    assert.ok(
      message.reply_markup?.inline_keyboard.flat().some(
        (button) => 'callback_data' in button && button.callback_data === action
      ),
      `Missing action ${action} for fixture reader ${id}`
    );
    await bot.handleUpdate({
      update_id: ++sequence,
      callback_query: {
        id: String(sequence),
        from: sender(id),
        chat_instance: String(id),
        message,
        data: action,
      },
    });
  }

  async function addBook(id: number, title: string) {
    await send(id, title);
    await tap(id, 'join_skip_author');
    await send(id, '80');
    await send(id, '5');
  }

  return { send, tap, addBook, messageFor };
}

async function captureBaseline(t: TestContext, db: DbClient) {
  t.mock.timers.enable({ apis: ['Date'], now });
  t.after(() => t.mock.timers.reset());
  const { send, tap, addBook, messageFor } = mockTelegram(db);

  await send(owner, '/start');
  await tap(owner, 'menu_create_challenge');
  await send(owner, 'Fixture reading group');
  await send(owner, '20');
  await send(owner, '2026-01-13');
  await send(owner, '0');
  await tap(owner, 'create_vis:private');
  await tap(owner, 'create_rule_books');
  await send(owner, '2');
  await tap(owner, 'create_rule_pages');
  await send(owner, '10');
  await tap(owner, 'create_rules_done');
  await tap(owner, 'create_confirm');

  const challenge = await db.get<Challenge>('SELECT * FROM challenges WHERE name = ?', [
    'Fixture reading group',
  ]);
  assert.ok(challenge);
  const challengeId = challenge.id;
  const ownerUser = await findByTelegramId(db, owner);
  assert.ok(ownerUser);
  assert.equal(challenge.owner_id, ownerUser.id);
  assert.equal(challenge.visibility, 'private');
  assert.equal(challenge.penalty_birr, 20);
  const ownerMembership = await findByChallengeAndUser(db, challenge.id, ownerUser.id);
  assert.equal(ownerMembership?.status, 'approved');
  assert.deepEqual(
    (await getChallengeRules(db, challenge.id)).map((rule) => [rule.rule_type, JSON.parse(rule.params)]),
    [['min_books', { count: 2 }], ['min_pages_per_day', { pages: 10 }]]
  );

  await tap(owner, `join_setup_books:${challenge.id}`);
  await addBook(owner, 'First owner book');
  await tap(owner, 'join_add_book');
  await addBook(owner, 'Second owner book');
  await tap(owner, 'join_submit');
  const [firstOwnerBook, secondOwnerBook] = await listByMembership(db, ownerMembership.id);
  assert.ok(firstOwnerBook && secondOwnerBook);

  await send(owner, '/start');
  await tap(owner, 'menu_my_challenges');
  await tap(owner, `challenge_view:${challenge.id}`);
  await tap(owner, `challenge_invite:${challenge.id}`);
  const invite = await db.get<InviteLink>('SELECT * FROM invite_links WHERE challenge_id = ?', [
    challenge.id,
  ]);
  assert.ok(invite);
  assert.ok(messageFor(owner).text.includes(`?start=invite_${invite.token}`));

  for (const [token, expiresAt, maxUses, useCount, text] of [
    ['expired', '2026-01-01T00:00:00Z', null, 0, /has expired/],
    ['exhausted', null, 1, 1, /maximum number of uses/],
  ] as const) {
    await db.run(
      `INSERT INTO invite_links (challenge_id, token, created_by, expires_at, max_uses, use_count, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [challenge.id, token, ownerUser.id, expiresAt, maxUses, useCount, now.toISOString()]
    );
    await send(unrelated, `/start invite_${token}`);
    assert.match(messageFor(unrelated).text, text);
  }

  for (const reader of [applicant, otherMember, pendingApplicant, rejectedApplicant]) {
    await send(reader, `/start invite_${invite.token}`);
    await tap(reader, `join_start:${challenge.id}`);
    await addBook(reader, 'First member book');
    await tap(reader, 'join_submit');
    assert.match(messageFor(reader).text, /Cannot submit join request/);
    await tap(reader, 'join_add_book');
    await addBook(reader, 'Second member book');
    await tap(reader, 'join_submit');
    assert.match(messageFor(reader).text, /Join Request Sent/);
    const user = await findByTelegramId(db, reader);
    assert.ok(user);
    const membership = await findByChallengeAndUser(db, challenge.id, user.id);
    assert.equal(membership?.status, 'pending');
    if (reader === rejectedApplicant) {
      await tap(owner, `join_reject:${membership.id}`);
      assert.match(messageFor(reader).text, /was declined/);
      assert.equal((await findByChallengeAndUser(db, challenge.id, user.id))?.status, 'rejected');
    } else if (reader !== pendingApplicant) {
      await tap(owner, `join_approve:${membership.id}`);
      assert.match(messageFor(reader).text, /Approved!/);
    }
  }
  assert.equal((await db.get<InviteLink>('SELECT * FROM invite_links WHERE id = ?', [invite.id]))?.use_count, 4);

  const approvedUser = await findByTelegramId(db, applicant);
  const earlierUser = await findByTelegramId(db, otherMember);
  assert.ok(approvedUser && earlierUser);
  const approved = await findByChallengeAndUser(db, challenge.id, approvedUser.id);
  const earlier = await findByChallengeAndUser(db, challenge.id, earlierUser.id);
  assert.ok(approved && earlier);
  await db.run('UPDATE memberships SET joined_at = ? WHERE id = ?', [
    '2026-01-14T08:00:00Z', earlier.id,
  ]);
  const [memberBook] = await listByMembership(db, approved.id);
  assert.ok(memberBook);

  async function log(reader: number, commitmentId: number, pages: number, note?: string) {
    await send(reader, '/start');
    await tap(reader, 'menu_log_reading');
    await tap(reader, `log_ch:${challengeId}`);
    await tap(reader, `log_book:${commitmentId}`);
    await tap(reader, `log_date:${day}`);
    await send(reader, String(pages));
    if (note) await send(reader, note);
    else await tap(reader, 'log_skip_note');
    await tap(reader, 'log_confirm');
  }

  await log(owner, firstOwnerBook.id, 0);
  assert.equal((await getByKey(db, ownerMembership.id, firstOwnerBook.id, day))?.pages_read, 0);
  await log(owner, firstOwnerBook.id, 3, 'Fixture note');
  const original = await getByKey(db, ownerMembership.id, firstOwnerBook.id, day);
  assert.ok(original);
  assert.equal(original.note, 'Fixture note');
  await log(owner, firstOwnerBook.id, 4);
  await log(owner, secondOwnerBook.id, 1);
  const updated = await getByKey(db, ownerMembership.id, firstOwnerBook.id, day);
  assert.deepEqual(
    { id: updated?.id, pages: updated?.pages_read, note: updated?.note },
    { id: original.id, pages: 4, note: null }
  );
  assert.match(messageFor(owner).text, /5\/10 pages/);
  await log(applicant, memberBook.id, 12, 'Fixture progress');
  assert.match(messageFor(applicant).text, /Daily target met/);

  await send(owner, '/start');
  await tap(owner, 'menu_my_challenges');
  await tap(owner, `challenge_view:${challenge.id}`);
  await tap(owner, `members_list:${challenge.id}`);
  await tap(owner, `member_reading:${challenge.id}:${approved.id}`);
  assert.match(messageFor(owner).text, /12\/80 pages \(15%\)/);
  assert.match(messageFor(owner).text, /Fixture progress/);
  await tap(owner, `members_list:${challenge.id}`);
  await tap(owner, `challenge_view:${challenge.id}`);
  await tap(owner, `balance_challenge:${challenge.id}`);
  assert.match(messageFor(owner).text, /You owe.*1002.*20 ETB/);
  assert.match(messageFor(owner).text, /1003.*owes you.*20 ETB/);
  await tap(owner, 'menu_main');
  await tap(owner, 'menu_my_balances');
  assert.match(messageFor(owner).text, /Total I Owe:.*20 ETB/);
  assert.match(messageFor(owner).text, /Total Owed to Me:.*20 ETB/);

  assert.equal(todayEAT(now), day);
  assert.equal(todayEAT(midnight), '2026-01-16');
  const balance = await getBalances(db, challenge.id, ownerUser.id, now);
  assert.deepEqual(
    balance?.memberBalances.map(({ otherMemberId, owedToOther, owedFromOther, net }) => (
      [otherMemberId, owedToOther, owedFromOther, net]
    )),
    [[approvedUser.id, 20, 0, 20], [earlierUser.id, 20, 40, -20]]
  );
  assert.equal(balance?.totalOwedByMe, 20);
  assert.equal(balance?.totalOwedToMe, 20);
  assert.deepEqual(await getMissedDays(db, challenge.id, ownerMembership.id, now), [day]);
  assert.deepEqual(await getMissedDays(db, challenge.id, ownerMembership.id, midnight), [day, '2026-01-16']);
  await db.run('UPDATE challenges SET grace_period_days = ? WHERE id = ?', [1, challenge.id]);
  assert.deepEqual(await getMissedDays(db, challenge.id, ownerMembership.id, now), []);
  assert.deepEqual(await getMissedDays(db, challenge.id, ownerMembership.id, midnight), [day]);

  for (let index = 1; index <= 6; index++) {
    await createChallenge(db, {
      ownerId: ownerUser.id,
      name: `Public fixture ${index}`,
      penaltyBirr: 20,
      startDate: day,
      visibility: 'public',
    });
  }
  await db.run("UPDATE challenges SET status = 'ended' WHERE name = ?", ['Public fixture 1']);
  await createChallenge(db, {
    ownerId: ownerUser.id,
    name: 'Public fixture 7',
    penaltyBirr: 20,
    startDate: day,
    visibility: 'public',
  });
  await send(unrelated, '/start');
  await tap(unrelated, 'menu_browse_challenges');
  assert.match(messageFor(unrelated).text, /Page 1\/2/);
  await tap(unrelated, 'browse_page:1');
  assert.match(messageFor(unrelated).text, /Page 2\/2/);
  assert.deepEqual(
    messageFor(unrelated).reply_markup?.inline_keyboard.flat()
      .filter(({ text }) => text.includes('fixture'))
      .map(({ text }) => text),
    ['📚 Public fixture 2 (20 ETB)']
  );
  assert.ok((await getUserBalances(db, ownerUser.id, now)).some(
    ({ challengeName }) => challengeName === 'Public fixture 1'
  ));
}

test('current Telegram workflow and EAT balances on SQLite', async (t) => {
  const db = createSqliteDb(':memory:');
  t.after(() => db.close());
  await captureBaseline(t, db.client);
});

test('current Telegram workflow and EAT balances on local D1', {
  skip: process.env['LANBEB_TEST_D1'] !== '1',
}, async (t) => {
  const { getPlatformProxy } = await import('wrangler');
  const directory = await mkdtemp(join(tmpdir(), 'lanbeb-baseline-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const configPath = join(directory, 'wrangler.json');
  await writeFile(configPath, JSON.stringify({
    name: 'lanbeb-baseline',
    compatibility_date: '2025-12-01',
    d1_databases: [{
      binding: 'DB',
      database_name: 'lanbeb-baseline',
      database_id: '00000000-0000-4000-8000-000000000001',
    }],
  }));
  const platform = await getPlatformProxy<{ DB: D1DatabaseLike }>({
    configPath,
    persist: false,
    remoteBindings: false,
  });
  t.after(() => platform.dispose());
  const schema = await readFile(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8');
  const statements = schema.replace(/^--.*$/gm, '').split(';').map((sql) => sql.trim()).filter(Boolean);
  const db = createD1Db(platform.env.DB);
  await db.batch(statements.map((sql) => ({ sql })));
  await captureBaseline(t, db);
});

const sqliteSource = process.env['LANBEB_TEST_SQLITE_SOURCE'];
const sqliteRestore = process.env['LANBEB_TEST_SQLITE_RESTORE'];

test('SQLite backup restores the existing records', {
  skip: !sqliteSource && !sqliteRestore,
}, (t) => {
  assert.ok(sqliteSource && sqliteRestore, 'Set both source and restore paths.');
  const source = new Database(sqliteSource, { readonly: true, fileMustExist: true });
  t.after(() => source.close());
  const restore = new Database(sqliteRestore, { readonly: true, fileMustExist: true });
  t.after(() => restore.close());
  assert.ok(restore.pragma('integrity_check', { simple: true }) === 'ok', 'Restore integrity check failed.');

  const tableList = "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name";
  const tables = source.prepare<[], { name: string }>(tableList).all();
  assert.deepEqual(restore.prepare(tableList).all(), tables);
  for (const { name } of tables) {
    const table = '"' + name.replaceAll('"', '""') + '"';
    const rows = `SELECT * FROM ${table} ORDER BY rowid`;
    const digest = (db: Database.Database) => {
      const hash = createHash('sha256');
      for (const row of db.prepare(rows).iterate()) hash.update(JSON.stringify(row) + '\n');
      return hash.digest('hex');
    };
    assert.ok(digest(restore) === digest(source), `Restored rows differ in ${name}.`);
  }
});
