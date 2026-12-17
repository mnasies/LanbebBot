import assert from 'node:assert/strict';
import { insertInitialCommitments } from '../src/core/models/commitment';
import { findByChallengeAndUser } from '../src/core/models/membership';
import { getBalances } from '../src/core/services/balance';
import { createChallenge } from '../src/core/services/challenge';
import { adjustFinalizedDay, finalizeDueReadingDays, listFinalizedReadingDays, readingDeadline } from '../src/core/services/reading-days';
import { logReading } from '../src/core/services/reading-log';
import { createDueReminders, listNotices, readNotice, setReminderHour } from '../src/core/services/mini-app-notices';
import { createReader, readingApi, testReadingDatabases } from './fixtures/mini-app-phase-5';

testReadingDatabases('Days finalize once after grace and charges use overlapping eligibility', async (t, db) => {
  const setTime = (value: string) => t.mock.timers.setTime(Date.parse(value));
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-02-15T18:00:00Z') });
  const owner = await createReader(db, 701, 'Owner');
  const reader = await createReader(db, 702, 'Reader');
  const visitor = await createReader(db, 703, 'Visitor');
  const group = await createChallenge(db, {
    ownerId: owner.id, name: 'Day rules', startDate: '2026-02-15', penaltyBirr: 25,
    gracePeriodDays: 1, finalizedDays: true,
  });
  const ownerMembership = await findByChallengeAndUser(db, group.id, owner.id);
  assert.ok(ownerMembership);
  const now = new Date().toISOString();
  await db.run(`INSERT INTO memberships (challenge_id, user_id, status, joined_at, created_at)
    VALUES (?, ?, 'approved', ?, ?)`, [group.id, reader.id, now, now]);
  const readerMembership = await findByChallengeAndUser(db, group.id, reader.id);
  assert.ok(readerMembership);
  const commitment = { bookTitle: 'Small book', totalPages: 10, pagesPerDay: 7, startingPage: 5 };
  const mine = (await insertInitialCommitments(db, ownerMembership.id, [commitment]))?.[0];
  const theirs = (await insertInitialCommitments(db, readerMembership.id, [commitment]))?.[0];
  assert.ok(mine && theirs);
  const log = (userId: number, commitmentId: number, logDate: string, pagesRead: number) =>
    logReading(db, { userId, commitmentId, challengeId: group.id, logDate, pagesRead });
  assert.equal(readingDeadline('2026-02-15', 1), '2026-02-16T21:00:00.000Z');
  assert.equal(readingDeadline('2026-02-15', 0), '2026-02-15T21:00:00.000Z');
  setTime('2026-02-16T20:59:59Z');
  assert.equal(await finalizeDueReadingDays(db), 0);
  await log(owner.id, mine.id, '2026-02-15', 0);
  await log(owner.id, mine.id, '2026-02-16', 3);
  setTime('2026-02-16T21:00:00Z');
  await assert.rejects(log(owner.id, mine.id, '2026-02-15', 1), /grace period ended/);
  assert.equal(await finalizeDueReadingDays(db), 1);
  assert.equal(await finalizeDueReadingDays(db), 0);
  const first = await listFinalizedReadingDays(db, group.id, '2026-02-15');
  assert.deepEqual(first.map(({ goal, outcome }) => [goal, outcome]), [[5, 'none']]);
  assert.equal((await getBalances(db, group.id, owner.id))?.totalOwedByMe, 0);
  const ownerNotices = await listNotices(db, owner.id);
  const readerNotices = await listNotices(db, reader.id);
  assert.equal(ownerNotices.notices.filter((notice) => notice.kind === 'missed').length, 1);
  assert.equal(readerNotices.notices.filter((notice) => notice.kind === 'missed').length, 1);
  assert.equal((await listNotices(db, visitor.id)).notices.length, 0);
  const noticeId = ownerNotices.notices.find((notice) => notice.kind === 'missed')?.id;
  assert.ok(noticeId);
  assert.equal(await readNotice(db, visitor.id, noticeId), null);
  assert.ok(await readNotice(db, owner.id, noticeId));
  assert.ok((await listNotices(db, owner.id)).notices.find((notice) => notice.id === noticeId)?.read);
  await setReminderHour(db, reader.id, 12);
  await log(reader.id, theirs.id, '2026-02-16', 5);
  await setReminderHour(db, owner.id, 12);
  setTime('2026-02-17T09:00:00Z');
  await createDueReminders(db);
  await createDueReminders(db);
  assert.equal((await listNotices(db, reader.id)).notices.filter((notice) => notice.kind === 'reminder').length, 0);
  assert.equal((await listNotices(db, owner.id)).notices.filter((notice) => notice.kind === 'reminder').length, 1);
  setTime('2026-02-17T21:00:00Z');
  await Promise.all([finalizeDueReadingDays(db), finalizeDueReadingDays(db)]);
  const second = (await listFinalizedReadingDays(db, group.id, '2026-02-16')).filter((row) => row.date === '2026-02-16');
  assert.deepEqual(second.map(({ goal, outcome }) => [goal, outcome]), [[5, 'below'], [5, 'met']]);
  assert.equal((await getBalances(db, group.id, owner.id))?.totalOwedByMe, 25);
  const api = `/api/challenges/${group.id}/reading-days`;
  assert.equal((await readingApi(db, visitor, api)).status, 404);
  const memberResults = await (await readingApi(db, reader, api)).json();
  assert.equal(memberResults.results.length, 1);
  assert.equal(memberResults.results[0].membershipId, readerMembership.id);
  assert.equal(await adjustFinalizedDay(db, {
    actorId: reader.id, challengeId: group.id, membershipId: ownerMembership.id, date: '2026-02-16', pages: 5, reason: 'wrong actor',
  }), null);
  assert.ok(await adjustFinalizedDay(db, {
    actorId: owner.id, challengeId: group.id, membershipId: ownerMembership.id, date: '2026-02-16', pages: 5, reason: 'Corrected total',
  }));
  const updated = (await listFinalizedReadingDays(db, group.id, '2026-02-16'))[0];
  assert.equal(updated?.originalPages, 3);
  assert.equal(updated?.outcome, 'met');
  assert.equal((await getBalances(db, group.id, owner.id))?.totalOwedByMe, 0);
  assert.equal((await listNotices(db, reader.id)).notices.filter((notice) => notice.kind === 'missed').length, 1);
  assert.ok(await adjustFinalizedDay(db, {
    actorId: owner.id, challengeId: group.id, membershipId: ownerMembership.id, date: '2026-02-15', pages: 1, reason: 'Reading confirmed',
  }));
  assert.ok((await listNotices(db, reader.id)).notices.find((notice) => notice.kind === 'missed')?.corrected);
});
