import assert from 'node:assert/strict';
import type { DbClient } from '../src/core/db';
import { findByChallengeAndUser } from '../src/core/models/membership';
import { getMissedDays } from '../src/core/services/balance';
import type { User } from '../src/core/types';
import { handleMiniAppRequest } from '../src/http/mini-app';
import { issueMiniAppSession } from '../src/http/mini-app-auth';
import type { MiniAppLibraryDetail, MiniAppLibraryHistory, MiniAppToday } from '../src/mini-app/contracts';
import { createReader, testReadingDatabases } from './fixtures/mini-app-phase-5';

const secret = 'fixture-library-session-secret';
const token = 'fixture-library-bot';
const today = '2026-02-15';
const nextDay = '2026-02-16';

async function api(db: DbClient, user: User, path: string, method = 'GET', data?: unknown) {
  return handleMiniAppRequest(new Request('https://lanbeb.example' + path, {
    method,
    headers: { Authorization: `Bearer ${await issueMiniAppSession(user.id, secret)}`, 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data),
  }), { db, botToken: token, sessionSecret: secret, botUsername: 'fixture_lanbeb_bot' });
}

testReadingDatabases('Library keeps personal progress private and credits only the selected challenge', async (t, db) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(today + 'T12:00:00Z') });
  const owner = await createReader(db, 1001, 'Owner');
  const reader = await createReader(db, 1002, 'Reader');
  const other = await createReader(db, 1003, 'Other');
  const request = (actor: User, path: string, body: unknown) => api(db, actor, path, 'POST', body);
  const save = (actor: User, path: string, body: unknown) => api(db, actor, path, 'PUT', body);
  const value = async (actor: User, path: string) => (await api(db, actor, path)).json();
  const catalog = '/api/me/library';
  const newBook = async (title: string, totalPages: number, startingPage: number) => {
    const response = await request(reader, catalog, { title, totalPages, startingPage });
    assert.equal(response.status, 201);
    return (await response.json()).book;
  };
  const book = await newBook('A long book', 240, 80);
  const edition = await newBook('A long book', 215, 0);
  assert.notEqual(book.id, edition.id);
  assert.equal((await request(reader, catalog, { title: 'Bad start', totalPages: 20, startingPage: 20 })).status, 400);
  const bookRoot = `${catalog}/${book.id}`;
  const personalLog = `${bookRoot}/logs/${today}`;
  assert.equal((await api(db, other, bookRoot)).status, 404);
  assert.equal((await api(db, other, personalLog)).status, 404);
  assert.equal((await save(other, personalLog, { pagesRead: 1 })).status, 404);
  assert.equal((await save(reader, `${bookRoot}/logs/${nextDay}`, { pagesRead: 1 })).status, 400);

  const makeChallenge = async (name: string, penaltyBirr = 0) => {
    const response = await request(owner, '/api/challenges', { name, penaltyBirr, visibility: 'public', startDate: '2026-02-13', gracePeriodDays: 0 });
    assert.equal(response.status, 201);
    const { challengeId } = await response.json();
    return { challengeId, path: `/api/challenges/${challengeId}` };
  };
  const first = await makeChallenge('First group');
  const second = await makeChallenge('Second group');
  const linked = { libraryBookId: book.id, pagesPerDay: 20 };
  assert.equal((await request(other, first.path + '/join-requests', { books: [linked] })).status, 400);
  const join = async (challenge: typeof first, commitment: unknown) => {
    const applied = await request(reader, challenge.path + '/join-requests', { books: [commitment] });
    assert.equal(applied.status, 201);
    const member = await findByChallengeAndUser(db, challenge.challengeId, reader.id);
    assert.ok(member);
    const reviewed = await request(owner, challenge.path + `/join-requests/${member.id}/decision`, { decision: 'approved' });
    assert.equal(reviewed.status, 200);
    const setup = await value(reader, challenge.path + '/my-commitments');
    return { member, commitmentId: setup.books[0].id };
  };
  const a = await join(first, linked);
  const firstLog = `${first.path}/logs/${a.commitmentId}`;
  assert.equal((await save(reader, firstLog + '/2026-02-14', { pagesRead: 12 })).status, 409);
  const credited = await save(reader, firstLog + '/' + today, { pagesRead: 12, note: 'Visible group note' });
  assert.equal(credited.status, 200);
  assert.equal((await credited.json()).totalPagesOnDate, 12);
  assert.equal((await value(reader, bookRoot) as MiniAppLibraryDetail).book.position, 92);

  const b = await join(second, linked);
  const secondLog = `${second.path}/logs/${b.commitmentId}/${today}`;
  assert.equal((await value(reader, secondLog)).entry, null);
  assert.equal((await save(reader, personalLog, { pagesRead: 8, note: 'Private note' })).status, 200);
  assert.equal((await value(reader, bookRoot)).book.position, 100);
  const todayView = await value(reader, '/api/me/today') as MiniAppToday;
  assert.equal(todayView.challenges.find((group) => group.id === first.challengeId)?.pagesToday, 12);
  assert.equal(todayView.challenges.find((group) => group.id === second.challengeId)?.pagesToday, 0);
  const memberView = await value(owner, first.path + `/members/${a.member.id}`);
  assert.equal(memberView.books[0].startingPage, 80);
  assert.equal(memberView.books[0].pagesLogged, 12);
  assert.equal(memberView.books[0].percentComplete, 38);
  assert.equal(memberView.recentLogs[0].note, 'Visible group note');
  assert.ok(!JSON.stringify(memberView).includes('Private note'));
  const group = await value(owner, first.path + '/members');
  const publicBook = group.members.find((member: { id: number }) => member.id === a.member.id).books[0];
  assert.equal(publicBook.pagesLogged, 12);
  assert.equal(publicBook.startingPage, 80);
  assert.equal((await api(db, other, first.path + '/members')).status, 404);

  // Two competing destinations both see 140 pages remaining. Only one can commit.
  const competing = await Promise.all([
    save(reader, personalLog, { pagesRead: 148 }),
    save(reader, secondLog, { pagesRead: 140 }),
  ]);
  assert.deepEqual(competing.map((entry) => entry.status).sort(), [200, 400]);
  assert.equal((await value(reader, bookRoot)).book.position, 240);
  assert.equal((await save(reader, personalLog, { pagesRead: 0 })).status, 200);

  const replace = await request(reader, first.path + '/replace-book', {
    commitmentId: a.commitmentId, book: { libraryBookId: edition.id, startingPage: 0, pagesPerDay: 15 },
  });
  assert.equal(replace.status, 200);
  assert.equal((await replace.json()).effectiveOn, nextDay);
  t.mock.timers.setTime(Date.parse(nextDay + 'T12:00:00Z'));
  assert.equal((await save(reader, firstLog + '/' + nextDay, { pagesRead: 1 })).status, 409);
  const options = await value(reader, first.path + '/my-commitments');
  const replacement = options.books.find((item: { libraryBookId: number }) => item.libraryBookId === edition.id);
  assert.ok(replacement);
  assert.equal(replacement.firstDate, nextDay);
  assert.equal((await value(reader, firstLog + '/' + today)).entry.note, 'Visible group note');

  const small = await newBook('A short edition', 100, 98);
  const final = await makeChallenge('Final pages group');
  const c = await join(final, { libraryBookId: small.id, pagesPerDay: 15 });
  const finalSave = await save(reader, final.path + `/logs/${c.commitmentId}/${nextDay}`, { pagesRead: 2 });
  assert.equal(finalSave.status, 200);
  assert.equal((await finalSave.json()).dailyTarget, 2);
  assert.equal((await value(reader, `${catalog}/${small.id}`)).book.position, 100);
  t.mock.timers.setTime(Date.parse('2026-02-17T12:00:00Z'));
  const finalToday = await value(reader, '/api/me/today') as MiniAppToday;
  assert.equal(finalToday.challenges.find((group) => group.id === final.challengeId)?.dailyTarget, 0);
  assert.deepEqual(await getMissedDays(db, final.challengeId, c.member.id), []);

  const paid = await makeChallenge('ETB group', 20);
  const d = await join(paid, { bookTitle: 'Paid book', startingPage: 80, totalPages: 100, pagesPerDay: 30 });
  const payLog = await save(reader, paid.path + `/logs/${d.commitmentId}/2026-02-17`, { pagesRead: 30 });
  assert.equal(payLog.status, 200);
  assert.equal((await payLog.json()).dailyTarget, 30);
  assert.equal((await request(reader, paid.path + '/replace-book', {
    commitmentId: d.commitmentId, book: { libraryBookId: edition.id, pagesPerDay: 12 },
  })).status, 409);

  const requestToDecline = await request(other, first.path + '/join-requests', {
    books: [{ bookTitle: 'A different book', totalPages: 100, pagesPerDay: 10 }],
  });
  assert.equal(requestToDecline.status, 201);
  const pending = await findByChallengeAndUser(db, first.challengeId, other.id);
  assert.ok(pending);
  assert.equal((await value(other, '/api/me/challenges')).challenges[0].role, 'pending');
  assert.equal((await request(owner, `${first.path}/join-requests/${pending.id}/decision`, { decision: 'rejected' })).status, 200);
  assert.deepEqual((await value(other, '/api/me/challenges')).declined, [{ id: first.challengeId, name: 'First group' }]);
  assert.equal((await value(other, first.path)).applicationStatus, 'declined');

  assert.equal((await request(owner, first.path + '/management', { action: 'end', version: 0 })).status, 200);
  assert.equal((await request(owner, first.path + '/management', { action: 'archive', version: 1 })).status, 200);
  const historyPath = catalog + '/history';
  const firstFilter = `${historyPath}?challenge=${first.challengeId}&book=${book.id}&from=${today}&to=${today}`;
  const history = await value(reader, firstFilter) as MiniAppLibraryHistory;
  assert.equal(history.entries.length, 1);
  assert.equal(history.entries[0]?.note, 'Visible group note');
  assert.ok(history.entries[0]?.archivedOn);
  assert.equal((await value(owner, firstFilter)).entries.length, 0);
  assert.equal((await value(other, firstFilter)).entries.length, 0);
  assert.equal((await api(db, reader, historyPath + '?from=2026-02-30')).status, 400);
  assert.equal((await api(db, reader, historyPath + '?before=wrong')).status, 400);
  assert.equal((await request(owner, first.path + '/management', { action: 'restore', version: 2 })).status, 200);
  assert.equal((await value(reader, firstFilter)).entries[0].archivedOn, null);

  // Many distinct entries on one day exercise the cursor tie break.
  for (let i = 0; i < 21; i++) {
    const item = await newBook(`History book ${i}`, 50, 0);
    assert.equal((await save(reader, `${catalog}/${item.id}/logs/${today}`, { pagesRead: 5 })).status, 200);
  }
  const personal = historyPath + '?challenge=personal';
  const page = await value(reader, personal) as MiniAppLibraryHistory;
  assert.equal(page.entries.length, 20);
  assert.ok(page.next);
  const rest = await value(reader, personal + '&before=' + encodeURIComponent(page.next)) as MiniAppLibraryHistory;
  assert.equal(rest.entries.length, 2);
  assert.equal(rest.next, null);
  assert.equal(new Set([...page.entries, ...rest.entries].map((entry) => entry.bookId)).size, 22);
});

testReadingDatabases('Archived books restore and last-book deletion preserves challenge records', async (t,db)=>{
  const {todayEAT,addDays}=await import('../src/core/date');
  const date=todayEAT();
  const owner=await createReader(db,901,'Owner');
  const guest=await createReader(db,902,'Guest');
  const catalog='/api/me/library';
  const call=(path:string, body:object)=>api(db,owner,path,'POST',body);
  const book=(await (await call(catalog,{title:'River',startingPage:0,totalPages:100})).json()).book;
  const path=catalog+'/'+book.id;
  const detail=async()=>await (await api(db,owner,path)).json();
  const initial=await detail();
  assert.equal((await api(db,guest,path,'POST',{action:'delete',revision:initial.revision})).status,404);
  assert.equal((await api(db,owner,path+'/logs/'+date,'PUT',{pagesRead:2})).status,200);
  assert.equal((await call(path,{action:'archive',revision:initial.revision})).status,200);
  assert.equal((await (await api(db,owner,catalog)).json()).books.length,0);
  assert.equal((await (await api(db,owner,catalog+'?archived=1')).json()).books[0].position,2);
  assert.equal((await api(db,owner,path+'/logs/'+date,'PUT',{pagesRead:3})).status,404);
  assert.equal((await call(path,{action:'restore',revision:initial.revision})).status,200);
  const group=await (await call('/api/challenges',{name:'Club',startDate:date,penaltyBirr:0,visibility:'public',gracePeriodDays:0})).json();
  const setup='/api/challenges/'+group.challengeId+'/commitments';
  assert.equal((await call(setup,{books:[{libraryBookId:book.id,pagesPerDay:3}]})).status,201);
  const linked=await detail();
  assert.equal(linked.links[0].last,1);
  assert.equal((await call(path,{action:'delete',revision:initial.revision})).status,400);
  await db.run(`INSERT INTO reading_logs(membership_id,commitment_id,log_date,pages_read,created_at,updated_at)
    SELECT membership_id,id,?,3,?,? FROM commitments WHERE library_book_id=?`,[date,date,date,book.id]);
  assert.equal((await call(path,{action:'delete',revision:linked.revision})).status,200);
  assert.equal((await api(db,owner,path)).status,404);
  assert.equal(await db.get('SELECT 1 FROM personal_reading_logs'),null);
  assert.ok(await db.get('SELECT 1 FROM reading_logs'));
  assert.equal((await db.get('SELECT retired_on FROM commitments'))?.retired_on,addDays(date,1));
  t.mock.timers.enable({apis:['Date'],now:new Date(addDays(date,1)+'T12:00:00Z')});
  assert.equal((await call(setup,{books:[{bookTitle:'Next',totalPages:60,pagesPerDay:2}]})).status,201);
});
