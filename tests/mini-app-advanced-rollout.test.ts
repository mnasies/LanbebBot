import assert from 'node:assert/strict';
import { insertInitialCommitments } from '../src/core/models/commitment';
import { findByChallengeAndUser } from '../src/core/models/membership';
import { getBalances } from '../src/core/services/balance';
import { createChallenge } from '../src/core/services/challenge';
import { finalizeDueReadingDays } from '../src/core/services/reading-days';
import { logReading } from '../src/core/services/reading-log';
import { listNotices } from '../src/core/services/mini-app-notices';
import { createReader, testReadingDatabases } from './fixtures/mini-app-phase-5';

testReadingDatabases('A prospective rollout retains legacy amounts and log identities', async (t, db) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-02-13T12:00:00Z') });
  const owner = await createReader(db, 909, 'Owner');
  const other = await createReader(db, 910, 'Reader');
  const group = await createChallenge(db, {
    ownerId: owner.id, name: 'Existing challenge', startDate: '2026-02-13', penaltyBirr: 10, gracePeriodDays: 0,
  });
  const today = new Date().toISOString();
  await db.run(`INSERT INTO memberships(challenge_id, user_id, status, created_at, joined_at)
    VALUES (?, ?, 'approved', ?, ?)`, [group.id, other.id, today, today]);
  const myMember = await findByChallengeAndUser(db, group.id, owner.id);
  const otherMember = await findByChallengeAndUser(db, group.id, other.id);
  assert.ok(myMember && otherMember);
  const edition = { bookTitle: 'Existing edition', totalPages: 100, pagesPerDay: 5 };
  const myBook = (await insertInitialCommitments(db, myMember.id, [edition]))?.[0];
  const otherBook = (await insertInitialCommitments(db, otherMember.id, [edition]))?.[0];
  assert.ok(myBook && otherBook);
  const log = (userId: number, commitmentId: number, logDate: string, pagesRead: number) =>
    logReading(db, { userId, commitmentId, challengeId: group.id, logDate, pagesRead });
  await log(owner.id, myBook.id, '2026-02-13', 0);
  await log(other.id, otherBook.id, '2026-02-13', 5);
  t.mock.timers.setTime(Date.parse('2026-02-14T12:00:00Z'));
  await log(owner.id, myBook.id, '2026-02-14', 5);
  await log(other.id, otherBook.id, '2026-02-14', 5);
  const previous = await getBalances(db, group.id, owner.id);
  assert.equal(previous?.totalOwedByMe, 10);
  const baseline = await db.all('SELECT id, membership_id, commitment_id, log_date, pages_read FROM reading_logs ORDER BY id');
  const books = await db.all('SELECT id, library_book_id FROM commitments ORDER BY id');

  await db.run('INSERT INTO reading_day_policy(challenge_id, first_date, next_date) VALUES (?, ?, ?)',
    [group.id, '2026-02-15', '2026-02-15']);
  t.mock.timers.setTime(Date.parse('2026-02-15T12:00:00Z'));
  assert.deepEqual(await getBalances(db, group.id, owner.id), previous);
  await assert.rejects(log(owner.id, myBook.id, '2026-02-14', 0), /grace period ended/);
  await log(owner.id, myBook.id, '2026-02-15', 5);
  await log(other.id, otherBook.id, '2026-02-15', 0);
  t.mock.timers.setTime(Date.parse('2026-02-16T12:00:00Z'));
  await finalizeDueReadingDays(db);
  const next = await getBalances(db, group.id, owner.id);
  assert.equal(next?.totalOwedByMe, 0);
  assert.equal(next?.memberBalances[0]?.owedToOther, 10);
  assert.equal(next?.memberBalances[0]?.owedFromOther, 10);
  assert.deepEqual(await db.all('SELECT id, membership_id, commitment_id, log_date, pages_read FROM reading_logs WHERE log_date < ? ORDER BY id', ['2026-02-15']), baseline);
  assert.deepEqual(await db.all('SELECT id, library_book_id FROM commitments ORDER BY id'), books);
  const missed = (await listNotices(db, owner.id)).notices.filter((notice) => notice.kind === 'missed');
  assert.deepEqual(missed.map(({ date, memberName }) => ({ date, memberName })), [{ date: '2026-02-15', memberName: 'Reader' }]);
});
