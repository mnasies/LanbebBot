import assert from 'node:assert/strict';
import { insertInitialCommitments } from '../src/core/models/commitment';
import { findByChallengeAndUser } from '../src/core/models/membership';
import { createChallenge } from '../src/core/services/challenge';
import { addLibraryBook, writePersonalEntry } from '../src/core/services/library';
import { logReading } from '../src/core/services/reading-log';
import { createReader, readingApi, testReadingDatabases } from './fixtures/mini-app-phase-5';
import type { ReadingStats } from '../src/mini-app/reading-stats';

testReadingDatabases('Statistics use EAT and separate private activity from challenge pages', async (t, db) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-02-16T20:58:00Z') });
  const reader = await createReader(db, 171, 'Reader');
  const owner = await createReader(db, 172, 'Owner');
  const guest = await createReader(db, 173, 'Guest');
  const challenge = await createChallenge(db, {
    ownerId: owner.id, name: 'Stats challenge', penaltyBirr: 0, startDate: '2026-02-14',
  });
  const now = new Date().toISOString();
  await db.run(`INSERT INTO memberships(challenge_id, user_id, status, created_at, joined_at)
    VALUES (?, ?, 'approved', ?, ?)`, [challenge.id, reader.id, now, now]);
  const membership = await findByChallengeAndUser(db, challenge.id, reader.id);
  assert.ok(membership);
  const book = await addLibraryBook(db, reader.id, { title: 'Shared edition', author: null, totalPages: 240, startingPage: 80 });
  const commitment = (await insertInitialCommitments(db, membership.id, [{
    bookTitle: book.title, totalPages: book.total_pages, pagesPerDay: 10, libraryBookId: book.id, startingPage: 80,
  }]))?.[0];
  assert.ok(commitment);
  await writePersonalEntry(db, reader.id, book.id, '2026-02-15', 4, 'Private fixture');
  await writePersonalEntry(db, reader.id, book.id, '2026-02-16', 5);
  await logReading(db, { userId: reader.id, challengeId: challenge.id, commitmentId: commitment.id, logDate: '2026-02-16', pagesRead: 12 });
  t.mock.timers.setTime(Date.parse('2026-02-16T21:00:00Z'));
  await writePersonalEntry(db, reader.id, book.id, '2026-02-17', 0);
  const response = await readingApi(db, reader, '/api/me/stats?weeks=12');
  assert.equal(response.status, 200);
  const all = await response.json() as ReadingStats;
  assert.equal(all.today, '2026-02-17');
  assert.equal(all.days.find((day) => day.date === '2026-02-16')?.pages, 17);
  assert.equal(all.days.at(-1)?.pages, 0);
  assert.deepEqual([all.totalPages, all.readingDays, all.bestStreak, all.averagePages], [21, 2, 2, 11]);
  assert.equal((await (await readingApi(db, reader, '/api/me/stats?source=personal')).json() as ReadingStats).totalPages, 9);
  assert.equal((await (await readingApi(db, reader, '/api/me/stats?source=' + challenge.id)).json() as ReadingStats).totalPages, 12);
  const sharedPath = `/api/challenges/${challenge.id}/stats`;
  assert.equal((await readingApi(db, guest, sharedPath)).status, 404);
  const group = await (await readingApi(db, owner, sharedPath)).json() as ReadingStats;
  assert.equal(group.totalPages, 12);
  assert.ok(!JSON.stringify(group).includes('Private fixture'));
  assert.equal((await (await readingApi(db, guest, '/api/me/stats')).json() as ReadingStats).totalPages, 0);
  assert.equal((await readingApi(db, reader, '/api/me/stats?weeks=200')).status, 400);
  assert.equal((await readingApi(db, null, '/api/me/stats')).status, 401);
});
