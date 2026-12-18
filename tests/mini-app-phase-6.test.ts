import assert from 'node:assert/strict';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createSqliteDb } from '../src/core/db-sqlite';
import { insertInitialCommitments } from '../src/core/models/commitment';
import { findByChallengeAndUser } from '../src/core/models/membership';
import { getByKey } from '../src/core/models/reading-log';
import { createChallenge, createInviteLink } from '../src/core/services/challenge';
import type { User } from '../src/core/types';
import { handleMiniAppRequest } from '../src/http/mini-app';
import { issueMiniAppSession } from '../src/http/mini-app-auth';
import { createReader, readingApi, readingChat } from './fixtures/mini-app-phase-5';

test('Phase 6 keeps app writes in chat during rollback and after relaunch on a restored backup', async (t) => {
  const date = '2026-02-14';
  const origin = 'https://lanbeb.example';
  const sessionSecret = 'fixture-only-phase6-key';
  t.mock.timers.enable({ apis: ['Date'], now: new Date(date + 'T08:00:00Z') });
  const directory = await mkdtemp(join(tmpdir(), 'lanbeb-phase6-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const source = createSqliteDb(join(directory, 'source.db'));
  t.after(source.close);
  const owner = await createReader(source.client, 841, 'Fixture owner');
  const applicant = await createReader(source.client, 842, 'Fixture applicant');
  const challenge = await createChallenge(source.client, {
    ownerId: owner.id, name: 'Restored reading club', penaltyBirr: 20, startDate: date, visibility: 'private',
  });
  const membership = await findByChallengeAndUser(source.client, challenge.id, owner.id);
  assert.ok(membership);
  const [book] = await insertInitialCommitments(source.client, membership.id, [
    { bookTitle: 'Restored book', totalPages: 100, pagesPerDay: 10 },
  ]) ?? [];
  assert.ok(book);
  const invite = await createInviteLink(source.client, challenge.id, owner.id);
  const backup = join(directory, 'backup.db');
  const restoredPath = join(directory, 'restored.db');
  await source.raw.backup(backup);
  await copyFile(backup, restoredPath);
  const restored = createSqliteDb(restoredPath);
  t.after(restored.close);
  const db = restored.client;
  assert.equal(restored.raw.pragma('integrity_check', { simple: true }), 'ok');
  assert.deepEqual(await findByChallengeAndUser(db, challenge.id, owner.id), membership);

  const prefix = `/api/challenges/${challenge.id}`;
  const queue = prefix + '/join-requests';
  async function app(actor: User, path: string, body?: unknown) {
    return handleMiniAppRequest(new Request(origin + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Authorization': `Bearer ${await issueMiniAppSession(actor.id, sessionSecret)}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }), { db, botToken: 'fixture-bot', sessionSecret });
  }
  const launchButtons = (chat: ReturnType<typeof readingChat>) =>
    chat.message().reply_markup?.inline_keyboard.flat().filter((button) => 'web_app' in button);
  const pilot = readingChat(db, owner, origin + '/app/');
  await pilot.say('/start');
  assert.deepEqual(launchButtons(pilot), [{ text: 'Open Lanbeb', web_app: { url: origin + '/app/' } }]);
  assert.equal((await app(applicant, '/api/invites/preview', { token: invite.token })).status, 200);
  const logPath = prefix + `/logs/${book.id}/${date}`;
  const entry = { pagesRead: 17, note: 'Saved on the app during the trial' };
  assert.equal((await readingApi(db, owner, logPath, entry)).status, 200);
  assert.equal((await app(applicant, queue, {
    inviteToken: invite.token,
    books: [{ bookTitle: 'Applicant book', totalPages: 200, pagesPerDay: 10 }],
  })).status, 201);
  const saved = await getByKey(db, membership.id, book.id, date);
  const pending = await findByChallengeAndUser(db, challenge.id, applicant.id);
  assert.ok(saved && pending);

  const chatOnly = readingChat(db, owner);
  await chatOnly.say('/start');
  assert.deepEqual(launchButtons(chatOnly), []);
  await chatOnly.tap('menu_my_challenges');
  await chatOnly.tap(`challenge_view:${challenge.id}`);
  await chatOnly.tap(`join_pending_list:${challenge.id}`);
  assert.match(chatOnly.message().text, /Fixture applicant/);
  await chatOnly.say('/start');
  await chatOnly.tap('menu_log_reading');
  await chatOnly.tap(`log_ch:${challenge.id}`);
  await chatOnly.tap(`log_book:${book.id}`);
  await chatOnly.tap(`log_date:${date}`);
  assert.match(chatOnly.message().text, /already logged \*17 pages/);

  await pilot.say('/start');
  assert.equal(launchButtons(pilot)?.length, 1);
  assert.deepEqual(await (await readingApi(db, owner, logPath)).json(), { entry });
  const reopenedQueue = await (await app(owner, queue)).json();
  assert.deepEqual(reopenedQueue.requests.map(({ id, name }: { id: number; name: string }) => [id, name]), [[pending.id, applicant.first_name]]);
  assert.deepEqual(await getByKey(db, membership.id, book.id, date), saved);
  assert.deepEqual(await findByChallengeAndUser(db, challenge.id, applicant.id), pending);
  assert.equal(await getByKey(source.client, membership.id, book.id, date), null);
  assert.equal(await findByChallengeAndUser(source.client, challenge.id, applicant.id), null);
});
