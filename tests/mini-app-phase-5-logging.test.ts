import assert from 'node:assert/strict';
import { insertInitialCommitments } from '../src/core/models/commitment';
import { createOrResetPending, findByChallengeAndUser } from '../src/core/models/membership';
import { getByKey } from '../src/core/models/reading-log';
import { createChallenge } from '../src/core/services/challenge';
import { createReader, readingApi, readingChat, testReadingDatabases } from './fixtures/mini-app-phase-5';

testReadingDatabases('Phase 5 uses one log across chat and the Mini App', async (t, db) => {
  const now = new Date('2026-02-13T21:05:00Z');
  const today = '2026-02-14';
  t.mock.timers.enable({ apis: ['Date'], now });
  const owner = await createReader(db, 801, 'Reader');
  const pending = await createReader(db, 802, 'Pending reader');
  const challenge = await createChallenge(db, {
    ownerId: owner.id, name: 'Reading parity', penaltyBirr: 20, startDate: '2026-02-13', endDate: today,
  });
  const another = await createChallenge(db, {
    ownerId: owner.id, name: 'Another challenge', penaltyBirr: 20, startDate: '2026-02-13',
  });
  const ownerMembership = await findByChallengeAndUser(db, challenge.id, owner.id);
  const anotherMembership = await findByChallengeAndUser(db, another.id, owner.id);
  assert.ok(ownerMembership && anotherMembership);
  await createOrResetPending(db, challenge.id, pending.id);
  const first = { bookTitle: 'First book', totalPages: 150, pagesPerDay: 10 };
  const books = await insertInitialCommitments(db, ownerMembership.id, [first, { ...first, bookTitle: 'Second book' }]);
  const foreignBooks = await insertInitialCommitments(db, anotherMembership.id, [first]);
  assert.ok(books?.[0] && books[1] && foreignBooks?.[0]);
  const [one, two] = books;
  const prefix = `/api/challenges/${challenge.id}`;
  const logPath = (id: number, date: string) => `${prefix}/logs/${id}/${date}`;
  const entry = logPath(one.id, today);
  assert.deepEqual(await (await readingApi(db, owner, `${prefix}/my-commitments`)).json(), {
    name: challenge.name, firstDate: '2026-02-13', lastDate: today, dates: [today, '2026-02-13', '2026-02-12'],
    books: [
      { id: one.id, title: first.bookTitle, pagesPerDay: 10, libraryBookId: one.library_book_id, canReplace: false },
      { id: two.id, title: 'Second book', pagesPerDay: 10, libraryBookId: two.library_book_id, canReplace: false },
    ],
  });
  assert.equal((await readingApi(db, null, entry)).status, 401);
  assert.equal((await readingApi(db, pending, entry)).status, 404);
  assert.equal((await readingApi(db, pending, entry, { pagesRead: 1 })).status, 404);
  assert.equal((await readingApi(db, owner, logPath(foreignBooks[0].id, today), { pagesRead: 1 })).status, 404);
  assert.deepEqual(await (await readingApi(db, owner, entry)).json(), { entry: null });

  const chat = readingChat(db, owner);
  async function openChatEntry(id: number) {
    await chat.say('/start');
    await chat.tap('menu_log_reading');
    await chat.tap(`log_ch:${challenge.id}`);
    await chat.tap(`log_book:${id}`);
    await chat.tap(`log_date:${today}`);
  }
  await openChatEntry(one.id);
  await chat.say('14');
  await chat.say('From Telegram');
  await chat.tap('log_confirm');
  assert.match(chat.message().text, /14\/20 pages/);
  assert.deepEqual(await (await readingApi(db, owner, entry)).json(), {
    entry: { pagesRead: 14, note: 'From Telegram' },
  });
  const savedByChat = await getByKey(db, ownerMembership.id, one.id, today);
  assert.ok(savedByChat);

  const savedByApp = await readingApi(db, owner, entry, { pagesRead: 16, note: ' From the app ' });
  assert.equal(savedByApp.status, 200);
  assert.deepEqual(await savedByApp.json(), {
    entry: { pagesRead: 16, note: 'From the app' }, date: today, wasUpdate: true,
    totalPagesOnDate: 16, dailyTarget: 20, targetMet: false,
  });
  await openChatEntry(one.id);
  assert.match(chat.message().text, /already logged \*16 pages/);

  const otherEntry = logPath(two.id, today);
  const nextBook = await (await readingApi(db, owner, otherEntry, { pagesRead: 5 })).json();
  assert.equal(nextBook.wasUpdate, false);
  assert.equal(nextBook.totalPagesOnDate, 21);
  assert.equal(nextBook.targetMet, true);

  await chat.say('17');
  await chat.say('Edited in Telegram');
  await chat.tap('log_confirm');
  assert.match(chat.message().text, /Daily target met/);
  assert.deepEqual(await (await readingApi(db, owner, entry)).json(), {
    entry: { pagesRead: 17, note: 'Edited in Telegram' },
  });
  for (let retry = 0; retry < 2; retry++) {
    const cleared = await readingApi(db, owner, entry, { pagesRead: 0, note: '  ' });
    assert.equal(cleared.status, 200);
    assert.deepEqual((await cleared.json()).entry, { pagesRead: 0, note: null });
  }
  assert.equal((await getByKey(db, ownerMembership.id, one.id, today))?.id, savedByChat.id);
  assert.equal((await db.all('SELECT id FROM reading_logs WHERE membership_id = ?', [ownerMembership.id])).length, 2);

  for (const failed of ['2026-02-15', '2026-02-12', '2026-02-31', 'not-a-date']) {
    assert.equal((await readingApi(db, owner, logPath(one.id, failed), { pagesRead: 1 })).status, 400);
  }
  for (const invalid of [{ pagesRead: -1 }, { pagesRead: 1.25 }, { pagesRead: 50_001 }, { pagesRead: 1, note: 'x'.repeat(301) }]) {
    assert.equal((await readingApi(db, owner, entry, invalid)).status, 400);
  }
  t.mock.timers.setTime(now.valueOf() + 24 * 60 * 60 * 1000);
  const afterEnd = await readingApi(db, owner, logPath(one.id, '2026-02-15'), { pagesRead: 1 });
  assert.equal(afterEnd.status, 400);
  assert.match((await afterEnd.json()).reasons[0], /after the challenge end date/);
});
