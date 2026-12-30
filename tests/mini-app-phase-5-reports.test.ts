import assert from 'node:assert/strict';
import { insertInitialCommitments } from '../src/core/models/commitment';
import { createOrResetPending, findByChallengeAndUser, updateStatus } from '../src/core/models/membership';
import { createChallenge } from '../src/core/services/challenge';
import { logReading } from '../src/core/services/reading-log';
import type { MiniAppBalances, MiniAppChallengeBalance, MiniAppMemberDetails } from '../src/mini-app/contracts';
import { createReader, readingApi, readingChat, testReadingDatabases } from './fixtures/mini-app-phase-5';

testReadingDatabases('Phase 5 matches chat progress and ETB balances at the EAT boundary', async (t, db) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-02-13T08:00:00Z') });
  const [owner, slow, fast, pending, unrelated] = await Promise.all(
    ['Owner', 'Less reading', 'More reading', 'Pending', 'Unrelated'].map((name, index) => createReader(db, 810 + index, name))
  );
  assert.ok(owner && slow && fast && pending && unrelated);
  await db.run("UPDATE users SET username='reader_handle' WHERE id=?", [slow.id]);
  const profile = await (await readingApi(db,owner,'/api/readers/'+slow.id)).json();
  assert.equal(profile.username,'reader_handle');
  const challenge = await createChallenge(db, {
    ownerId: owner.id, name: 'Active reading group', penaltyBirr: 20, startDate: '2026-02-13',
  });
  const ended = await createChallenge(db, {
    ownerId: owner.id, name: 'Ended solo reading', penaltyBirr: 30,
    startDate: '2026-02-13', endDate: '2026-02-14', gracePeriodDays: 1,
  });
  for (const peer of [slow, fast]) {
    const membership = await createOrResetPending(db, challenge.id, peer.id);
    await updateStatus(db, membership.id, 'approved');
  }
  const pendingMembership = await createOrResetPending(db, challenge.id, pending.id);

  async function setup(challengeId: number, userId: number) {
    const membership = await findByChallengeAndUser(db, challengeId, userId);
    assert.ok(membership);
    const books = await insertInitialCommitments(db, membership.id, [
      { bookTitle: 'Boundary Book', totalPages: 100, pagesPerDay: 10 },
    ]);
    assert.ok(books?.[0]);
    return { membershipId: membership.id, commitmentId: books[0].id };
  }
  const ownerBook = await setup(challenge.id, owner.id);
  const slowBook = await setup(challenge.id, slow.id);
  const fastBook = await setup(challenge.id, fast.id);
  const soloBook = await setup(ended.id, owner.id);
  const boundary = Date.parse('2026-02-14T21:00:00Z');
  t.mock.timers.setTime(boundary - 1000);
  for (const [userId, commitmentId, logDate, pagesRead, note] of [
    [owner.id, ownerBook.commitmentId, '2026-02-13', 10, null],
    [owner.id, ownerBook.commitmentId, '2026-02-14', 4, 'Saved chapter note'],
    [slow.id, slowBook.commitmentId, '2026-02-14', 5, null],
    [fast.id, fastBook.commitmentId, '2026-02-13', 10, null],
    [fast.id, fastBook.commitmentId, '2026-02-14', 10, null],
  ] as const) {
    await logReading(db, { challengeId: challenge.id, userId, commitmentId, logDate, pagesRead, note });
  }
  await db.run("UPDATE challenges SET status = 'ended' WHERE id = ?", [ended.id]);
  const path = `/api/challenges/${challenge.id}`;

  for (const viewer of [pending, unrelated]) {
    for (const suffix of ['/members', `/members/${ownerBook.membershipId}`, '/balance']) {
      assert.equal((await readingApi(db, viewer, path + suffix)).status, 404);
    }
    assert.deepEqual((await (await readingApi(db, viewer, '/api/me/balances')).json()).challenges, []);
  }
  assert.equal((await readingApi(db, owner, `${path}/members/${pendingMembership.id}`)).status, 404);
  assert.equal((await readingApi(db, owner, `${path}/members/${soloBook.membershipId}`)).status, 404);

  const chat = readingChat(db, owner);
  await chat.say('/start');
  await chat.tap('menu_my_challenges');
  await chat.tap(`challenge_view:${challenge.id}`);
  await chat.tap(`members_list:${challenge.id}`);
  const members = (await (await readingApi(db, owner, path + '/members')).json()).members;
  assert.equal(members.length, 3);
  for (const member of members) {
    const expected = `${member.name} — Today ${member.todayPagesLogged}/${member.dailyTarget}p`;
    assert.ok(chat.message().reply_markup?.inline_keyboard.flat().some(({ text }) => text.includes(expected)));
  }
  const detailPath = `${path}/members/${ownerBook.membershipId}`;
  await chat.tap(`member_reading:${challenge.id}:${ownerBook.membershipId}`);
  const before = await (await readingApi(db, fast, detailPath)).json() as MiniAppMemberDetails;
  assert.equal(before.todayPagesLogged, 4);
  assert.match(chat.message().text, /Today: 4 pages/);
  assert.match(chat.message().text, /14\/100 pages \(14%\)/);
  assert.deepEqual(before.books, [{ title: 'Boundary Book', totalPages: 100, pagesPerDay: 10, pagesLogged: 14, percentComplete: 14 }]);
  assert.deepEqual(before.recentLogs, [
    { bookTitle: 'Boundary Book', date: '2026-02-14', pagesRead: 4, note: 'Saved chapter note' },
    { bookTitle: 'Boundary Book', date: '2026-02-13', pagesRead: 10, note: null },
  ]);
  assert.match(chat.message().text, /Saved chapter note/);
  const expectedMemberBalances = [[slow.first_name, -20], [fast.first_name, 20]];

  async function balances(viewer: Awaited<ReturnType<typeof createReader>>, activeMisses: number, endedMisses: number) {
    await chat.say('/start');
    await chat.tap('menu_my_balances');
    const rollup = await (await readingApi(db, viewer, '/api/me/balances')).json() as MiniAppBalances;
    assert.deepEqual([rollup.totalOwedByMe, rollup.totalOwedToMe, rollup.netOverall], [20, 20, 0]);
    assert.match(chat.message().text, /Total I Owe:\* 20 ETB/);
    assert.match(chat.message().text, /Total Owed to Me:\* 20 ETB/);
    const active = await (await readingApi(db, viewer, path + '/balance')).json() as MiniAppChallengeBalance;
    const solo = rollup.challenges.find((item) => item.challengeId === ended.id);
    assert.equal(active.missedDaysCount, activeMisses);
    assert.equal(solo?.missedDaysCount, endedMisses);
    assert.deepEqual(solo?.memberBalances, []);
    assert.deepEqual(active, rollup.challenges.find((item) => item.challengeId === challenge.id));
    assert.deepEqual(active.memberBalances.map(({ name, net }) => [name, net]), expectedMemberBalances);
    assert.match(chat.message().text, /Less reading\* owes you: \*20 ETB\*/);
    assert.match(chat.message().text, /You owe \*More reading\*: \*20 ETB\*/);
    await chat.tap('menu_main');
    await chat.tap('menu_my_challenges');
    await chat.tap(`challenge_view:${challenge.id}`);
    await chat.tap(`balance_challenge:${challenge.id}`);
    assert.match(chat.message().text, new RegExp(`Missed days evaluated: \\*${activeMisses}\\*`));
  }

  await balances(owner, 1, 1);
  t.mock.timers.setTime(boundary);
  const after = await (await readingApi(db, owner, detailPath)).json() as MiniAppMemberDetails;
  assert.equal(after.todayPagesLogged, 0);
  assert.deepEqual(after.recentLogs, before.recentLogs);
  await balances(owner, 2, 2);
});
