import assert from 'node:assert/strict';
import { findByChallengeAndUser } from '../src/core/models/membership';
import { insertInitialCommitments, listByMembership } from '../src/core/models/commitment';
import { getBalances } from '../src/core/services/balance';
import { createChallenge } from '../src/core/services/challenge';
import { changeChallengeActivity } from '../src/core/services/challenge-management';
import { finalizeDueReadingDays, listFinalizedReadingDays } from '../src/core/services/reading-days';
import { getEditableLog, logReading } from '../src/core/services/reading-log';
import { handleMiniAppRequest } from '../src/http/mini-app';
import { issueMiniAppSession } from '../src/http/mini-app-auth';
import type { User } from '../src/core/types';
import { createReader, testReadingDatabases } from './fixtures/mini-app-phase-5';

testReadingDatabases('Invite revocation and rejoining preserve existing challenge credit', async (t, db) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-02-15T12:00:00Z') });
  const setDay = (date: string) => t.mock.timers.setTime(Date.parse(date + 'T12:00:00Z'));
  const owner = await createReader(db, 801, 'Owner');
  const reader = await createReader(db, 802, 'Reader');
  const outsider = await createReader(db, 803, 'Outsider');
  const group = await createChallenge(db, {
    ownerId: owner.id, name: 'Private groups', startDate: '2026-02-15', penaltyBirr: 20,
    visibility: 'private', gracePeriodDays: 0, finalizedDays: true,
  });
  const root = `/api/challenges/${group.id}`;
  const secret = 'participation-test-secret';
  const api = async (user: User, path: string, body?: Record<string, unknown>) =>
    handleMiniAppRequest(new Request('https://fixture.local' + path, {
      method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined,
      headers: { Authorization: `Bearer ${await issueMiniAppSession(user.id, secret)}`, 'Content-Type': 'application/json' },
    }), { db, sessionSecret: secret, botToken: 'fixture-token', botUsername: 'test_bot' });
  const makeInvite = async () => {
    const response = await api(owner, root + '/invites', { through: '2026-03-01', maxUses: 2 });
    assert.equal(response.status, 201);
    const { inviteUrl } = await response.json();
    const inviteToken = new URL(inviteUrl).searchParams.get('start')?.replace('invite_', '');
    assert.ok(inviteToken);
    const inventory = await (await api(owner, root + '/invites')).json();
    return { inviteToken, id: inventory.invites[0].id };
  };
  const book = { bookTitle: 'Edition', totalPages: 100, pagesPerDay: 5 };
  const first = await makeInvite();
  assert.equal((await api(reader, '/api/invites/preview', { token: first.inviteToken })).status, 200);
  assert.equal((await api(outsider, root + `/invites/${first.id}/revoke`, {})).status, 404);
  assert.equal((await api(owner, root + `/invites/${first.id}/revoke`, {})).status, 200);
  assert.equal((await api(reader, root + '/join-requests', { books: [book], inviteToken: first.inviteToken })).status, 404);
  const invite = await makeInvite();
  const join = () => api(reader, root + '/join-requests', { books: [book], inviteToken: invite.inviteToken });
  assert.equal((await join()).status, 201);
  let membership = await findByChallengeAndUser(db, group.id, reader.id);
  assert.ok(membership);
  const decision = root + `/join-requests/${membership.id}/decision`;
  assert.equal((await api(reader, root + '/participation', { reason: 'withdraw' })).status, 200);
  assert.equal((await api(owner, decision, { decision: 'approved' })).status, 409);
  assert.equal((await join()).status, 201);
  assert.equal((await api(owner, decision, { decision: 'approved' })).status, 200);
  const mine = await findByChallengeAndUser(db, group.id, owner.id);
  assert.ok(mine);
  const ownedBook = (await insertInitialCommitments(db, mine.id, [book]))?.[0];
  const readerBook = (await listByMembership(db, membership.id))[0];
  assert.ok(ownedBook && readerBook);
  setDay('2026-02-16');
  const input = { challengeId: group.id, userId: owner.id, commitmentId: ownedBook.id, logDate: '2026-02-16' };
  await logReading(db, { ...input, pagesRead: 5 });
  await logReading(db, {
    challengeId: group.id, userId: reader.id, commitmentId: readerBook.id, logDate: '2026-02-16', pagesRead: 2,
  });
  assert.equal((await api(outsider, root + '/participation', { reason: 'remove', membershipId: membership.id })).status, 409);
  assert.equal((await api(reader, root + '/participation', { reason: 'leave' })).status, 200);
  assert.equal((await api(reader, root + '/members')).status, 404);
  setDay('2026-02-17');
  await finalizeDueReadingDays(db);
  assert.equal((await getBalances(db, group.id, reader.id))?.totalOwedByMe, 20);
  assert.equal((await getBalances(db, group.id, owner.id))?.totalOwedToMe, 20);
  assert.equal((await join()).status, 410);
  const second = await makeInvite();
  assert.equal((await api(reader, root + '/join-requests', { books: [book], inviteToken: second.inviteToken })).status, 201);
  assert.equal((await api(owner, decision, { decision: 'approved' })).status, 200);
  membership = await findByChallengeAndUser(db, group.id, reader.id);
  assert.ok(membership);
  assert.deepEqual(await db.all(`SELECT starts_on, ends_before FROM membership_periods WHERE membership_id = ? ORDER BY id`, [membership.id]),
    [{ starts_on: '2026-02-16', ends_before: '2026-02-17' }, { starts_on: '2026-02-18', ends_before: null }]);
  await changeChallengeActivity(db, group.id, owner.id, 0, 'pause');
  await assert.rejects(getEditableLog(db, { ...input, logDate: '2026-02-17' }), /paused/);
  setDay('2026-02-18');
  await finalizeDueReadingDays(db);
  assert.ok(!(await listFinalizedReadingDays(db, group.id, '2026-02-17')).some((day) => day.date === '2026-02-17'));
  await changeChallengeActivity(db, group.id, owner.id, 1, 'resume');
  assert.equal((await api(owner, root + '/participation', { reason: 'remove', membershipId: membership.id })).status, 200);
  assert.equal((await getBalances(db, group.id, reader.id))?.totalOwedByMe, 20);
  assert.equal((await db.get<{ pages_read: number }>('SELECT pages_read FROM reading_logs WHERE commitment_id = ?', [readerBook.id]))?.pages_read, 2);
});
