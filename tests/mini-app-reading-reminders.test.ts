import assert from 'node:assert/strict';
import { insertInitialCommitments } from '../src/core/models/commitment';
import { findByChallengeAndUser } from '../src/core/models/membership';
import { createChallenge } from '../src/core/services/challenge';
import { changeChallengeActivity } from '../src/core/services/challenge-management';
import { addLibraryBook, writePersonalEntry } from '../src/core/services/library';
import { listNotices, setReminderHour } from '../src/core/services/mini-app-notices';
import { logReading } from '../src/core/services/reading-log';
import { listReadingReminders } from '../src/core/services/reading-reminders';
import { createReader, readingApi, testReadingDatabases } from './fixtures/mini-app-phase-5';

testReadingDatabases('Dated reminders stay active until positive reading or the reporting cutoff', async (t, db) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-02-15T11:59:00Z') });
  const time = (value: string) => t.mock.timers.setTime(Date.parse(value));
  const owner = await createReader(db, 401, 'Owner');
  const solo = await createReader(db, 402, 'Solo');
  const soloBook = await addLibraryBook(db, solo.id, { title: 'Library book', author: null, startingPage: 30, totalPages: 200 });
  const makeChallenge = async (name: string, gracePeriodDays: number) => {
    const challenge = await createChallenge(db, {
      ownerId: owner.id, name, penaltyBirr: 0, startDate: '2026-02-15', gracePeriodDays, finalizedDays: true,
    });
    const member = await findByChallengeAndUser(db, challenge.id, owner.id);
    assert.ok(member);
    const book = (await insertInitialCommitments(db, member.id, [{
      bookTitle: name, totalPages: 200, pagesPerDay: 20,
    }]))?.[0];
    assert.ok(book);
    return { id: challenge.id, bookId: book.id };
  };
  const grace = await makeChallenge('With grace', 1);
  const sameDay = await makeChallenge('Same day', 0);
  const reminders = (userId = owner.id) => listReadingReminders(db, userId);
  const save = (item: typeof grace, logDate: string, pagesRead: number) => logReading(db, {
    userId: owner.id, challengeId: item.id, commitmentId: item.bookId, logDate, pagesRead,
  });
  assert.deepEqual(await reminders(), []);
  await setReminderHour(db, owner.id, 15);
  await setReminderHour(db, solo.id, 15);
  assert.deepEqual(await reminders(), []);
  time('2026-02-15T12:00:00Z');
  assert.equal((await reminders()).length, 2);
  assert.equal((await reminders(solo.id))[0]?.bookId, soloBook.id);
  const today = await (await readingApi(db, owner, '/api/me/today')).json();
  assert.equal(today.pendingReminders, 2);
  await save(grace, '2026-02-15', 0);
  assert.equal((await reminders()).length, 2);
  await save(grace, '2026-02-15', 2);
  assert.deepEqual((await reminders()).map((item) => item.challengeId), [sameDay.id]);
  await writePersonalEntry(db, solo.id, soloBook.id, '2026-02-15', 0);
  assert.equal((await reminders(solo.id)).length, 1);
  await save(grace, '2026-02-15', 0);
  time('2026-02-15T21:00:00Z');
  assert.deepEqual((await reminders()).map(({ relative, date, challengeId }) => [relative, date, challengeId]),
    [['yesterday', '2026-02-15', grace.id]]);
  assert.equal((await reminders(solo.id))[0]?.relative, 'yesterday');
  await save(grace, '2026-02-15', 5);
  await writePersonalEntry(db, solo.id, soloBook.id, '2026-02-15', 3);
  assert.deepEqual((await listNotices(db, owner.id)).reminders, []);
  assert.deepEqual(await reminders(solo.id), []);
  await save(grace, '2026-02-15', 0);
  time('2026-02-16T12:00:00Z');
  await changeChallengeActivity(db, grace.id, owner.id, 0, 'pause');
  const active = await reminders();
  assert.ok(active.some((item) => item.relative === 'yesterday' && item.challengeId === grace.id));
  assert.ok(!active.some((item) => item.relative === 'today' && item.challengeId === grace.id));
  time('2026-02-16T21:00:00Z');
  assert.ok(!(await reminders()).some((item) => item.challengeId === grace.id));
  await setReminderHour(db, solo.id, null);
  assert.deepEqual(await reminders(solo.id), []);
});
