import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import Database from 'better-sqlite3';
import type { DbClient } from '../src/core/db';
import { createSqliteDb } from '../src/core/db-sqlite';
import { findByChallengeAndUser } from '../src/core/models/membership';
import { changeChallengeActivity } from '../src/core/services/challenge-management';
import { getMissedDays, getBalances } from '../src/core/services/balance';
import { logReading, ReadingLogError } from '../src/core/services/reading-log';
import { handleMiniAppRequest } from '../src/http/mini-app';
import { issueMiniAppSession } from '../src/http/mini-app-auth';
import type { User } from '../src/core/types';
import { createReader, testReadingDatabases } from './fixtures/mini-app-phase-5';

const token = 'fixture-mini-app-management';
const secret = 'fixture-mini-app-management-secret';
const origin = 'https://lanbeb.example';
const clock = '2026-02-13T19:59:59Z';
const books = [{ bookTitle: 'Unread book', totalPages: 100, pagesPerDay: 15 }];

async function api(db: DbClient, actor: User, path: string, method = 'GET', values?: unknown) {
  return handleMiniAppRequest(new Request(origin + path, {
    method,
    headers: { Authorization: `Bearer ${await issueMiniAppSession(actor.id, secret)}`, 'Content-Type': 'application/json' },
    body: values === undefined ? undefined : JSON.stringify(values),
  }), { db, botToken: token, sessionSecret: secret, botUsername: 'fixture_lanbeb_bot' });
}

testReadingDatabases('Challenge management preserves logs and ETB obligations', async (t, db) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(clock) });
  const owner = await createReader(db, 401, 'Owner');
  const applicant = await createReader(db, 402, 'Applicant');
  const stranger = await createReader(db, 403, 'Stranger');
  const create = (penaltyBirr: number, endDate = '2026-02-16') => api(db, owner, '/api/challenges', 'POST', {
    name: 'Reading challenge', description: 'Notes for members', startDate: '2026-02-13', endDate,
    visibility: 'public', gracePeriodDays: 0, penaltyBirr,
  });
  assert.equal((await create(0, '2026-02-12')).status, 400);
  const response = await create(0);
  assert.equal(response.status, 201);
  const { challengeId } = await response.json();
  const root = `/api/challenges/${challengeId}`;
  const management = root + '/management';
  const act = (version: number, action: string, actor = owner) => api(db, actor, management, 'POST', { version, action });
  const detail = async (actor = owner) => (await api(db, actor, root)).json();
  assert.deepEqual((await detail()).management.actions, ['close_enrollment', 'pause', 'end']);
  assert.equal((await act(0, 'close_enrollment', stranger)).status, 404);
  assert.equal((await api(db, owner, management, 'PUT', {
    version: 0, name: 'Renamed reading group', description: 'Revised description', endDate: '2026-02-17',
  })).status, 200);
  assert.equal((await detail()).name, 'Renamed reading group');
  assert.equal((await detail()).endDate, '2026-02-17');
  const inviteResponse = await api(db, owner, root + '/invites', 'POST', {});
  const inviteToken = new URL((await inviteResponse.json()).inviteUrl).searchParams.get('start')!.slice(7);
  assert.equal((await api(db, owner, root + '/commitments', 'POST', { books })).status, 201);
  assert.equal((await api(db, applicant, root + '/join-requests', 'POST', { books, inviteToken })).status, 201);
  const pending = await findByChallengeAndUser(db, challengeId, applicant.id);
  assert.ok(pending);
  assert.equal((await act(1, 'close_enrollment')).status, 200);
  assert.equal((await act(1, 'close_enrollment')).status, 409);
  assert.equal((await detail()).management.scheduleEditable, false);
  assert.equal((await api(db, owner, management, 'PUT', {
    version: 2, name: 'Renamed reading group', endDate: null,
  })).status, 409);
  assert.equal((await api(db, stranger, root + '/join-requests', 'POST', { books, inviteToken })).status, 409);
  assert.equal((await api(db, applicant, '/api/invites/preview', 'POST', { token: inviteToken })).status, 200);
  assert.equal((await api(db, owner, root + `/join-requests/${pending.id}/decision`, 'POST', { decision: 'approved' })).status, 200);

  const reading = await (await api(db, owner, root + '/my-commitments')).json();
  const bookId = reading.books[0].id;
  const log = (date: string) => `${root}/logs/${bookId}/${date}`;
  assert.equal((await api(db, owner, log('2026-02-13'), 'PUT', { pagesRead: 15, note: 'Original entry' })).status, 200);
  t.mock.timers.setTime(Date.parse('2026-02-13T21:00:00Z'));
  const competing = await Promise.all([act(2, 'pause'), act(2, 'pause')]);
  assert.deepEqual(competing.map((result) => result.status).sort(), [200, 409]);
  assert.equal((await api(db, owner, log('2026-02-14'), 'PUT', { pagesRead: 15 })).status, 409);
  assert.equal((await act(3, 'archive')).status, 200);
  const archived = await detail();
  assert.equal(archived.archivedOn, '2026-02-14');
  assert.equal(archived.status, 'paused');
  assert.equal((await api(db, stranger, root)).status, 404);
  assert.equal((await api(db, stranger, '/api/invites/preview', 'POST', { token: inviteToken })).status, 409);
  assert.equal((await detail(applicant)).archivedOn, '2026-02-14');
  assert.equal((await api(db, owner, root + '/members')).status, 200);
  assert.equal((await act(4, 'restore')).status, 200);
  assert.equal((await detail()).status, 'paused');
  assert.equal((await detail()).acceptingApplications, false);

  t.mock.timers.setTime(Date.parse('2026-02-14T21:00:00Z'));
  assert.equal((await act(5, 'resume')).status, 200);
  assert.equal((await detail()).acceptingApplications, false);
  assert.equal((await act(6, 'open_enrollment')).status, 200);
  assert.equal((await api(db, owner, log('2026-02-14'), 'PUT', { pagesRead: 15 })).status, 409);
  assert.deepEqual((await (await api(db, owner, log('2026-02-13'))).json()).entry, { pagesRead: 15, note: 'Original entry' });
  const member = await findByChallengeAndUser(db, challengeId, owner.id);
  assert.ok(member);
  assert.deepEqual(await getMissedDays(db, challengeId, member.id), ['2026-02-15']);

  const racingDb: DbClient = {
    ...db,
    async get<T>(sql: string, params?: unknown[]) {
      if (sql.startsWith('INSERT INTO reading_logs')) {
        await changeChallengeActivity(db, challengeId, owner.id, 7, 'pause');
        await changeChallengeActivity(db, challengeId, owner.id, 8, 'archive');
      }
      return db.get<T>(sql, params);
    },
  };
  await assert.rejects(logReading(racingDb, {
    userId: owner.id, challengeId, commitmentId: bookId, logDate: '2026-02-15', pagesRead: 20,
  }), (error) => error instanceof ReadingLogError && error.code === 'closed');
  assert.equal((await act(9, 'restore')).status, 200);
  assert.equal((await act(10, 'end')).status, 200);
  assert.equal((await detail()).endDate, '2026-02-15');
  assert.equal((await act(11, 'archive')).status, 200);
  assert.equal((await act(12, 'restore')).status, 200);
  assert.equal((await detail()).status, 'ended');

  const enrollmentRace = await (await create(0)).json();
  const enrollmentDb: DbClient = {
    ...db,
    async batch(statements) {
      if (statements[0]?.sql.startsWith('INSERT INTO memberships')) {
        await changeChallengeActivity(db, enrollmentRace.challengeId, owner.id, 0, 'pause');
        await changeChallengeActivity(db, enrollmentRace.challengeId, owner.id, 1, 'archive');
      }
      return db.batch(statements);
    },
  };
  assert.equal((await api(enrollmentDb, stranger, `/api/challenges/${enrollmentRace.challengeId}/join-requests`, 'POST', { books })).status, 409);
  assert.equal(await findByChallengeAndUser(db, enrollmentRace.challengeId, stranger.id), null);

  const paid = await (await create(20, '2026-02-16')).json();
  const paidRoot = `/api/challenges/${paid.challengeId}`;
  assert.equal((await api(db, owner, paidRoot + '/management', 'POST', { action: 'pause', version: 0 })).status, 409);
  assert.equal((await api(db, owner, paidRoot + '/management', 'POST', { action: 'end', version: 0 })).status, 409);
  assert.equal((await api(db, owner, paidRoot + '/commitments', 'POST', { books })).status, 201);
  assert.equal((await api(db, applicant, paidRoot + '/join-requests', 'POST', { books })).status, 201);
  const paidMember = await findByChallengeAndUser(db, paid.challengeId, applicant.id);
  assert.ok(paidMember);
  assert.equal((await api(db, owner, paidRoot + `/join-requests/${paidMember.id}/decision`, 'POST', { decision: 'approved' })).status, 200);
  const paidReading = await (await api(db, owner, paidRoot + '/my-commitments')).json();
  assert.equal((await api(db, owner, paidRoot + `/logs/${paidReading.books[0].id}/2026-02-15`, 'PUT', { pagesRead: 15 })).status, 200);
  t.mock.timers.setTime(Date.parse('2026-02-16T21:00:00Z'));
  const before = await getBalances(db, paid.challengeId, owner.id);
  assert.ok(before && before.totalOwedToMe > 0);
  assert.equal((await api(db, owner, paidRoot + '/management', 'POST', { action: 'archive', version: 0 })).status, 200);
  assert.deepEqual(await getBalances(db, paid.challengeId, owner.id), before);
  assert.equal((await api(db, owner, paidRoot + '/management', 'POST', { action: 'restore', version: 1 })).status, 200);
  assert.deepEqual(await getBalances(db, paid.challengeId, owner.id), before);
});

test('SQLite management upgrade preserves existing records and positive penalties', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lanbeb-management-'));
  const path = join(dir, 'legacy.db');
  try {
    const old = new Database(path);
    old.exec(readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8'));
    old.exec(`
      INSERT INTO users(id,telegram_id,first_name,created_at) VALUES(2,100,'Legacy','2026-02-13');
      INSERT INTO challenges(id,owner_id,name,penalty_birr,start_date,created_at) VALUES(3,2,'Legacy',33,'2026-02-13','2026-02-13');
      INSERT INTO memberships(id,challenge_id,user_id,status,created_at) VALUES(5,3,2,'approved','2026-02-13');
      INSERT INTO commitments(id,membership_id,book_title,total_pages,pages_per_day,created_at) VALUES(7,5,'Old book',100,10,'2026-02-13');
      INSERT INTO reading_logs(id,membership_id,commitment_id,log_date,pages_read,note,created_at,updated_at)
      VALUES(9,5,7,'2026-02-13',10,'Kept note','2026-02-13','2026-02-13');
      INSERT INTO invite_links(id,challenge_id,token,created_by,created_at) VALUES(11,3,'still-valid',2,'2026-02-13');
    `);
    old.close();

    const opened = createSqliteDb(path);
    try {
      assert.deepEqual(opened.raw.pragma('foreign_key_check'), []);
      assert.deepEqual(opened.raw.prepare('SELECT id, penalty_birr, manage_version FROM challenges').get(),
        { id: 3, penalty_birr: 33, manage_version: 0 });
      assert.deepEqual(opened.raw.prepare('SELECT id, note FROM reading_logs').get(), { id: 9, note: 'Kept note' });
      assert.deepEqual(
        opened.raw.prepare('SELECT id, user_id, starting_page, position FROM library_book_progress').get(),
        { id: 7, user_id: 2, starting_page: 0, position: 10 },
      );
      assert.deepEqual(opened.raw.prepare('SELECT id, token FROM invite_links').get(), { id: 11, token: 'still-valid' });
    } finally {
      opened.close();
    }
    createSqliteDb(path).close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
