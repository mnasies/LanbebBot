import { InlineKeyboard, type Bot } from 'grammy';
import type { DbClient } from '../core/db';
import { isValidDateString } from '../core/date';
import { LibraryError, readPersonalEntry, writePersonalEntry } from '../core/services/library';
import { getEditableLog, logReading, ReadingLogError } from '../core/services/reading-log';
import { readToday } from '../http/mini-app-logging';
import { createOrUpdate } from '../core/models/user';
import { resetSession, type BotContext } from './session';
import { ensureUser, safeAnswerCallback, safeEditMessageText } from './handlers/start';

export function registerReadingChat(bot: Bot<BotContext>, db: DbClient, appUrl: string) {
  const menu = () => new InlineKeyboard().webApp('Open Lanbeb', appUrl).row().text('Log reading', 'menu_log_reading');
  bot.use(async (ctx, next) => {
    if (ctx.chat?.type === 'private') return next();
    await safeAnswerCallback(ctx);
    if (ctx.callbackQuery || ctx.message?.text?.startsWith('/')) {
      await ctx.reply('Open Lanbeb in a private chat.', { reply_markup: new InlineKeyboard().url('Open bot', `https://t.me/${ctx.me.username}`) });
    }
  });
  bot.command('start', async (ctx) => {
    if (!ctx.from) return;
    await createOrUpdate(db, { telegram_id: ctx.from.id, first_name: ctx.from.first_name, last_name: ctx.from.last_name, username: ctx.from.username });
    resetSession(ctx.session);
    const match = /^(invite|reader)_([A-Za-z0-9_-]+)$/.exec(ctx.match.trim());
    if (match) {
      const url = new URL(appUrl);
      url.hash = new URLSearchParams({ [match[1]!]: match[2]! }).toString();
      await ctx.reply(match[1] === 'invite' ? 'Open your challenge invitation.' : 'Open this reader’s profile.',
        { reply_markup: new InlineKeyboard().webApp('Open Lanbeb', url.href) });
    } else await ctx.reply('Open your reading journal or log pages here.', { reply_markup: menu() });
  });

  async function selectBook(ctx: BotContext, page = 0) {
    await safeAnswerCallback(ctx);
    const user = await ensureUser(ctx, db);
    if (!user) return;
    resetSession(ctx.session);
    const today = await readToday(db, user.id);
    const choices = today.challenges.flatMap(group => group.books.map(book => ({
      label: `${book.title} · ${group.name}`, group: group.id, id: book.id,
    }))).concat(today.personalBooks.map(book => ({ label: `${book.title} · Personal`, group: 0, id: book.id })));
    const kb = new InlineKeyboard();
    for (const item of choices.slice(page * 8, page * 8 + 8)) kb.text(item.label, `read:${item.group}:${item.id}:${today.date}`).row();
    if (page) kb.text('Previous', `log_page:${page - 1}`);
    if ((page + 1) * 8 < choices.length) kb.text('Next', `log_page:${page + 1}`);
    kb.row().webApp('Open Lanbeb', appUrl);
    await safeEditMessageText(ctx, choices.length ? 'Which book did you read today?' : 'Add a book in Lanbeb to start logging.', { reply_markup: kb });
  }
  bot.command('log', ctx => selectBook(ctx));
  bot.callbackQuery('menu_log_reading', ctx => selectBook(ctx));
  bot.callbackQuery(/^log_page:(\d+)$/, ctx => selectBook(ctx, Number(ctx.match[1])));

  bot.callbackQuery(/^read:(\d+):(\d+):(\d{4}-\d{2}-\d{2})$/, async ctx => {
    const user = await ensureUser(ctx, db);
    const challengeId = Number(ctx.match[1]), book = Number(ctx.match[2]), date = ctx.match[3]!;
    await safeAnswerCallback(ctx);
    resetSession(ctx.session);
    if (!user || !isValidDateString(date)) return;
    try {
      let title: string;
      let prior: number | undefined;
      if (challengeId) {
        const result = await getEditableLog(db, { userId: user.id, challengeId, commitmentId: book, logDate: date });
        title = result.book.book_title;
        prior = result.existing?.pages_read;
      } else {
        const result = await readPersonalEntry(db, user.id, book, date);
        title = result.book.title;
        prior = result.entry?.pages_read;
      }
      ctx.session.flow = 'log_reading';
      ctx.session.step = 'quick_pages';
      ctx.session.draft = { challengeId, commitmentId: book, logDate: date };
      const hint = prior === undefined ? '' : ` Currently saved: ${prior} pages. Your reply replaces this total.`;
      await safeEditMessageText(ctx, `${title} · ${date} (EAT)\nHow many pages did you read?${hint} You can add a note after the number.`,
        { reply_markup: new InlineKeyboard().text('Cancel', 'flow_cancel') });
    } catch (error) {
      if (!(error instanceof LibraryError || error instanceof ReadingLogError)) throw error;
      await safeEditMessageText(ctx, 'This book or date is unavailable.', { reply_markup: menu() });
    }
  });
  bot.on('message:text', async ctx => {
    if (ctx.session.step !== 'quick_pages') {
      await ctx.reply('Open Lanbeb or log your reading.', { reply_markup: menu() });
      return;
    }
    const match = /^(\d{1,5})(?:\s+([\s\S]{1,300}))?$/.exec(ctx.message.text.trim());
    if (!match || Number(match[1]) > 50000) {
      await ctx.reply('Send a whole number from 0 to 50,000, followed by an optional note of up to 300 characters.');
      return;
    }
    const user = await ensureUser(ctx, db);
    const { challengeId, commitmentId, logDate } = ctx.session.draft;
    if (!user || !commitmentId || !logDate) return;
    const pagesRead = Number(match[1]);
    try {
      if (challengeId) await logReading(db, { userId: user.id, challengeId, commitmentId, logDate, pagesRead,
        note: match[2] ?? null, preserveNote: match[2] === undefined });
      else await writePersonalEntry(db, user.id, commitmentId, logDate, pagesRead, match[2]);
    } catch (error) {
      if (!(error instanceof LibraryError || error instanceof ReadingLogError)) throw error;
      await ctx.reply(error.message, { reply_markup: new InlineKeyboard().text('Cancel', 'flow_cancel') });
      return;
    }
    resetSession(ctx.session);
    await ctx.reply(`Saved ${pagesRead} pages for ${logDate} (EAT).`, { reply_markup: menu() });
  });
  bot.on('callback_query:data', async ctx => {
    resetSession(ctx.session);
    await safeAnswerCallback(ctx);
    await safeEditMessageText(ctx, 'Open Lanbeb or log your reading.', { reply_markup: menu() });
  });
}
