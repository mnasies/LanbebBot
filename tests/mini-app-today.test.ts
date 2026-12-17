import assert from 'node:assert/strict';
import { insertInitialCommitments } from '../src/core/models/commitment';
import { createOrResetPending, findByChallengeAndUser } from '../src/core/models/membership';
import { getByKey } from '../src/core/models/reading-log';
import { createChallenge } from '../src/core/services/challenge';
import type { MiniAppToday } from '../src/mini-app/contracts';
import { createReader, readingApi, testReadingDatabases } from './fixtures/mini-app-phase-5';

testReadingDatabases('Today uses EAT and reflects legacy book progress and retried log edits', async (t, db) => {
  const beforeMidnight = new Date('2026-02-13T20:59:59Z');
  t.mock.timers.enable({ apis: ['Date'], now: beforeMidnight });
  const owner = await createReader(db, 851, 'Owner');
  const pending = await createReader(db, 852, 'Pending');
  const stranger = await createReader(db, 853, 'Unrelated');
  const challenge = await createChallenge(db, {
    ownerId: owner.id, name: 'Evening Books', penaltyBirr: 20, startDate: '2026-02-12', endDate: '2026-02-14',
  });
  const future = await createChallenge(db, {
    ownerId: owner.id, name: 'Tomorrow Books', penaltyBirr: 20, startDate: '2026-02-14',
  });
  const membership = await findByChallengeAndUser(db, challenge.id, owner.id);
  assert.ok(membership);
  const books = await insertInitialCommitments(db, membership.id, [
    { bookTitle: 'Book One', totalPages: 100, pagesPerDay: 12 },
    { bookTitle: 'Book Two', totalPages: 240, pagesPerDay: 8 },
  ]);
  assert.ok(books?.[0] && books[1]);
  const [one, two] = books;
  const waiting = await createOrResetPending(db, challenge.id, pending.id);
  const logRoot = `/api/challenges/${challenge.id}/logs`;
  const log = (book: number, date: string) => `${logRoot}/${book}/${date}`;
  const todayPath = '/api/me/today';

  assert.equal((await readingApi(db, owner, log(one.id, '2026-02-12'), { pagesRead: 30 })).status, 200);
  assert.equal((await readingApi(db, owner, log(two.id, '2026-02-13'), { pagesRead: 0 })).status, 200);
  assert.equal((await readingApi(db, owner, log(one.id, '2026-02-13'), { pagesRead: 6, note: 'A note for the group' })).status, 200);
  const first = await (await readingApi(db, owner, todayPath)).json() as MiniAppToday;
  assert.deepEqual(first, { date: '2026-02-13', personalBooks: [], challenges: [{
    id: challenge.id, name: challenge.name, pending: false, dailyTarget: 20, pagesToday: 6,
    books: [
      { id: one.id, libraryBookId: one.library_book_id, title: one.book_title, totalPages: 100, pagesLogged: 36, loggedToday: true },
      { id: two.id, libraryBookId: two.library_book_id, title: two.book_title, totalPages: 240, pagesLogged: 0, loggedToday: true },
    ],
  }] });
  assert.equal((await readingApi(db, null, todayPath)).status, 401);
  assert.deepEqual((await (await readingApi(db, stranger, todayPath)).json() as MiniAppToday).challenges, []);
  assert.deepEqual((await (await readingApi(db, pending, todayPath)).json() as MiniAppToday).challenges, [
    { id: challenge.id, name: challenge.name, pending: true, dailyTarget: 0, pagesToday: 0, books: [] },
  ]);
  assert.equal((await readingApi(db, pending, log(one.id, '2026-02-13'), { pagesRead: 9 })).status, 404);

  const original = await getByKey(db, membership.id, one.id, '2026-02-13');
  for (let retry = 0; retry < 2; retry++) {
    const updated = await (await readingApi(db, owner, log(one.id, '2026-02-13'), { pagesRead: 9 })).json();
    assert.deepEqual(updated.entry, { pagesRead: 9, note: 'A note for the group' });
    assert.equal(updated.totalPagesOnDate, 9);
  }
  const edited = await getByKey(db, membership.id, one.id, '2026-02-13');
  assert.ok(original && edited);
  assert.equal(edited.id, original.id);
  const cleared = await (await readingApi(db, owner, log(one.id, '2026-02-13'), { pagesRead: 9, note: null })).json();
  assert.deepEqual(cleared.entry, { pagesRead: 9, note: null });

  t.mock.timers.setTime(beforeMidnight.getTime() + 1000);
  const next = await (await readingApi(db, owner, todayPath)).json() as MiniAppToday;
  assert.equal(next.date, '2026-02-14');
  assert.deepEqual(next.challenges.map((item) => item.id), [future.id, challenge.id]);
  assert.equal(next.challenges[1]?.pagesToday, 0);
  assert.equal(next.challenges[1]?.books[0]?.pagesLogged, 39);
  assert.equal(next.challenges[1]?.books[0]?.loggedToday, false);
  assert.equal(waiting.status, 'pending');
});
