import { todayEAT } from '../src/core/date';
import assert from 'node:assert/strict';
import type { Api } from 'grammy';
import { deliverReadingReminders } from '../src/bot/reading-reminders';
import { createChallenge } from '../src/core/services/challenge';
import { insertInitialCommitments } from '../src/core/models/commitment';
import { findByChallengeAndUser } from '../src/core/models/membership';
import { addLibraryBook, readPersonalEntry } from '../src/core/services/library';
import { createReader, readingApi, readingChat, testReadingDatabases } from './fixtures/mini-app-phase-5';

const app = 'https://lanbeb.example/app/';
const preferences = { displayName: 'Bookworm', bio: 'Reading together', timezone: 'America/New_York',
  publicBooks: false, reminderHour: 9, theme: 'dark' };

testReadingDatabases('Reader book visibility and dashboard detail follow membership and ownership', async (_t, db) => {
  const owner = await createReader(db, 212, 'Owner');
  const reader = await createReader(db, 213, 'Reader');
  const guest = await createReader(db, 214, 'Guest');
  const club = await createChallenge(db, { ownerId: owner.id, name: 'Club', startDate: '2026-01-01', penaltyBirr: 0 });
  await db.run("INSERT INTO memberships(challenge_id,user_id,status,created_at) VALUES (?,?,'approved',?)",
    [club.id, reader.id, new Date().toISOString()]);
  const membership = await findByChallengeAndUser(db, club.id, reader.id);
  assert.ok(membership);
  await insertInitialCommitments(db, membership.id, [{ bookTitle: 'Shared book', totalPages: 99, pagesPerDay: 2 }]);
  await addLibraryBook(db, reader.id, { title: 'Personal book', author: null, totalPages: 88, startingPage: 0 });
  const path = '/api/readers/' + reader.id;
  assert.equal((await readingApi(db, null, path)).status, 401);
  assert.equal((await readingApi(db, reader, '/api/me/settings', { ...preferences, timezone: 'Not/AZone' })).status, 400);
  assert.equal((await readingApi(db, reader, '/api/me/settings', preferences)).status, 200);
  const profile = async (viewer: typeof reader) => (await readingApi(db, viewer, path)).json() as Promise<{
    books: Array<{ title: string }>; name: string; bio: string;
  }>;
  const shared = await profile(owner);
  assert.equal(shared.name, 'Bookworm');
  assert.equal(shared.bio, 'Reading together');
  assert.deepEqual(shared.books.map(b => b.title), ['Shared book']);
  assert.deepEqual((await profile(guest)).books, []);
  await readingApi(db, reader, '/api/me/settings', { ...preferences, publicBooks: true });
  assert.deepEqual((await profile(guest)).books.map(b => b.title), ['Personal book','Shared book']);
  await readingApi(db, reader, '/api/me/settings', preferences);
  assert.deepEqual((await profile(guest)).books, []);
  const dashboard = '/api/challenges/' + club.id + '/stats';
  assert.equal((await readingApi(db, guest, dashboard)).status, 404);
  const stats = async (viewer: typeof reader) => (await readingApi(db, viewer, dashboard)).json() as Promise<{ members: object[] }>;
  assert.deepEqual((await stats(reader)).members, [{ readerId:reader.id, name: 'Bookworm', pages: 0 }, { readerId:owner.id, name: 'Owner', pages: 0 }]);
  assert.ok((await stats(owner)).members.every(m => 'activeDays' in m && 'lastRead' in m));
  const challengePath = '/api/challenges/' + club.id;
  assert.equal((await readingApi(db, reader, challengePath, undefined, 'DELETE')).status, 404);
  assert.equal((await readingApi(db, owner, challengePath)).status, 200);
  assert.equal((await readingApi(db, owner, challengePath, undefined, 'DELETE')).status, 200);
  assert.equal((await readingApi(db, owner, challengePath)).status, 404);
  assert.equal(await findByChallengeAndUser(db, club.id, reader.id), null);
  assert.deepEqual((await db.all<{ title: string }>('SELECT title FROM library_books WHERE user_id=? ORDER BY title', [reader.id])).map(b => b.title),
    ['Personal book', 'Shared book']);
});

testReadingDatabases('Telegram reminders follow local time, deliver once and log the same personal book in chat', async (t, db) => {
  const before = new Date('2026-03-08T12:55:00Z'); // DST has started in New York.
  t.mock.timers.enable({ apis: ['Date'], now: before });
  const reader = await createReader(db, 215, 'Reader');
  const book = await addLibraryBook(db, reader.id, { title: 'Reminder book', author: null, totalPages: 100, startingPage: 0 });
  await readingApi(db, reader, '/api/me/settings', preferences);
  const messages: Array<{ text: string; buttons: Array<{ callback_data?: string; web_app?: { url: string } }> }> = [];
  const api = { sendMessage: async (to, text, opts) => {
    assert.equal(to, reader.telegram_id);
    assert.ok(opts?.reply_markup && 'inline_keyboard' in opts.reply_markup);
    messages.push({ text, buttons: opts.reply_markup.inline_keyboard.flat() });
    return { message_id: 1 };
  } } as Pick<Api,'sendMessage'>;
  await deliverReadingReminders(db, api, app, before);
  assert.equal(messages.length, 0);
  const now = new Date('2026-03-08T13:00:00Z');
  t.mock.timers.setTime(now.getTime());
  await Promise.all([deliverReadingReminders(db, api, app, now), deliverReadingReminders(db, api, app, now)]);
  assert.equal(messages.length, 1);
  assert.match(messages[0]!.text, /Reminder book/);
  const [chatButton, appButton] = messages[0]!.buttons;
  assert.equal(new URL(appButton!.web_app!.url).searchParams.get('log'), `0:${book.id}:2026-03-08`);
  const chat = readingChat(db, reader, app);
  await chat.say('/start');
  await chat.tap('menu_log_reading');
  await chat.tap(chatButton!.callback_data!);
  await chat.say('7');
  assert.equal((await readPersonalEntry(db, reader.id, book.id, '2026-03-08')).entry?.pages_read, 7);
  await deliverReadingReminders(db, api, app, now);
  assert.equal(messages.length, 1);
  await readingApi(db, reader, '/api/me/settings', { ...preferences, reminderHour: null });
  await deliverReadingReminders(db, api, app, new Date('2026-03-09T13:00:00Z'));
  assert.equal(messages.length, 1);
});

testReadingDatabases('Profile privacy survives legacy saves and public profiles share activity without notes', async (_t, db) => {
  const reader = await createReader(db, 301, 'Reader');
  const guest = await createReader(db, 302, 'Guest');
  const path = '/api/readers/' + reader.id;
  const save = (extra: object) => readingApi(db, reader, '/api/me/settings', {...preferences,...extra});
  assert.equal((await save({privateProfile:true,publicBooks:true})).status,200);
  await save({});
  assert.equal((await readingApi(db,guest,path)).status,404);
  assert.equal((await readingApi(db,reader,path)).status,200);
  assert.equal((await save({cover:'unknown'})).status,400);
  await save({privateProfile:false,cover:'forest'});
  const book = await addLibraryBook(db,reader.id,{title:'Private title',author:null,totalPages:70,startingPage:0});
  await db.run('INSERT INTO personal_reading_logs(book_id,log_date,pages_read,note) VALUES (?,?,9,?)',[book.id,todayEAT(),'Secret note']);
  const data = await (await readingApi(db,guest,path)).json() as Record<string,unknown>;
  assert.equal(data.cover,'forest');
  assert.deepEqual(data.days,[{date:todayEAT(),pages:9}]);
  assert.deepEqual(data.badges,['🌱 First Step']);
  assert.doesNotMatch(JSON.stringify(data),/Private title|Secret note/);
  assert.equal(data.telegram_id,undefined);
});
