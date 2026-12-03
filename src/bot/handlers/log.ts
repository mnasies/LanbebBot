// Handler: log reading flow (day selection, pages, note, editing) and viewing members' reading.
import type { Bot, NextFunction } from 'grammy';
import { addDays, isValidDateString, todayEAT } from '../../core/date';
import type { DbClient } from '../../core/db';
import { getById as getChallengeById } from '../../core/models/challenge';
import { listByMembership as listCommitmentsByMembership } from '../../core/models/commitment';
import { findByChallengeAndUser } from '../../core/models/membership';
import { getByKey } from '../../core/models/reading-log';
import {
  getMemberReadingDetails,
  listApprovedChallengesForUser,
  listChallengeMembersProgress,
  logReading,
} from '../../core/services/reading-log';
import {
  escapeMarkdown,
  formatLogDraftSummary,
  formatLogSavedSummary,
  formatMemberReadingDetails,
} from '../format';
import {
  backToMenuKeyboard,
  cancelKeyboard,
  challengeMembersKeyboard,
  logConfirmKeyboard,
  logDoneKeyboard,
  logNoCommitmentsKeyboard,
  logSelectBookKeyboard,
  logSelectChallengeKeyboard,
  logSelectDateKeyboard,
  logSkipNoteKeyboard,
  memberReadingKeyboard,
} from '../keyboards';
import { resetSession, type BotContext } from '../session';
import {
  ensureUser,
  parseIntInRange,
  safeAnswerCallback,
  safeEditMessageText,
  sanitizeText,
} from './start';

async function startLogReading(ctx: BotContext, db: DbClient): Promise<void> {
  await safeAnswerCallback(ctx);

  const user = await ensureUser(ctx, db);
  if (!user) return;

  resetSession(ctx.session);
  const items = await listApprovedChallengesForUser(db, user.id);

  if (items.length === 0) {
    const text =
      `📖 *Log Reading*\n\n` +
      `You are not an approved member of any active challenge yet. Join or create a challenge first!`;
    await safeEditMessageText(ctx, text, {
      parse_mode: 'Markdown',
      reply_markup: backToMenuKeyboard(),
    });
    return;
  }

  ctx.session.flow = 'log_reading';
  ctx.session.step = 'select_challenge';

  await safeEditMessageText(ctx, `📖 *Log Reading*\n\nSelect a challenge:`, {
    parse_mode: 'Markdown',
    reply_markup: logSelectChallengeKeyboard(items),
  });
}

async function handleSelectChallenge(
  ctx: BotContext,
  db: DbClient,
  challengeId: number
): Promise<void> {
  const user = await ensureUser(ctx, db);
  if (!user) return;

  const [challenge, membership] = await Promise.all([
    getChallengeById(db, challengeId),
    findByChallengeAndUser(db, challengeId, user.id),
  ]);
  if (!challenge || challenge.status !== 'active' || !membership || membership.status !== 'approved') {
    await safeAnswerCallback(ctx, 'You are not an approved member of this active challenge.');
    return;
  }

  const commitments = await listCommitmentsByMembership(db, membership.id);
  await safeAnswerCallback(ctx);

  const today = todayEAT();
  if (challenge.start_date > today) {
    resetSession(ctx.session);
    await safeEditMessageText(
      ctx,
      `⏳ *${escapeMarkdown(challenge.name)}*\n\nThis challenge starts on \`${challenge.start_date}\` (EAT). Come back to log reading once it begins!`,
      {
        parse_mode: 'Markdown',
        reply_markup: backToMenuKeyboard(),
      }
    );
    return;
  }

  if (commitments.length === 0) {
    resetSession(ctx.session);
    await safeEditMessageText(
      ctx,
      `📖 *${escapeMarkdown(challenge.name)}*\n\nYou haven't committed to any books in this challenge yet. Set up your books first to start logging:`,
      {
        parse_mode: 'Markdown',
        reply_markup: logNoCommitmentsKeyboard(challengeId),
      }
    );
    return;
  }

  resetSession(ctx.session);
  ctx.session.flow = 'log_reading';
  ctx.session.step = 'select_book';
  ctx.session.draft = {
    challengeId,
    membershipId: membership.id,
  };

  await safeEditMessageText(
    ctx,
    `📖 *Log Reading — ${escapeMarkdown(challenge.name)}*\n\nSelect the book you read:`,
    {
      parse_mode: 'Markdown',
      reply_markup: logSelectBookKeyboard(commitments),
    }
  );
}

async function promptDateStep(ctx: BotContext, useEdit: boolean): Promise<void> {
  ctx.session.step = 'select_date';
  const today = todayEAT();
  const yesterday = addDays(today, -1);
  const twoDaysAgo = addDays(today, -2);
  const bookTitle = ctx.session.draft.bookTitle ?? 'this book';

  const text =
    `📅 *Select Date (EAT)*\n\n` +
    `Which date are you logging for *${escapeMarkdown(bookTitle)}*?\n` +
    `Choose a button or type a date in \`YYYY-MM-DD\` format:`;

  const opts = {
    parse_mode: 'Markdown' as const,
    reply_markup: logSelectDateKeyboard(today, yesterday, twoDaysAgo),
  };

  if (useEdit) {
    await safeEditMessageText(ctx, text, opts);
  } else {
    await ctx.reply(text, opts);
  }
}

async function validateAndSetDate(
  ctx: BotContext,
  db: DbClient,
  logDate: string,
  useEdit: boolean
): Promise<void> {
  const challengeId = ctx.session.draft.challengeId;
  const membershipId = ctx.session.draft.membershipId;
  const commitmentId = ctx.session.draft.commitmentId;

  if (!challengeId || !membershipId || !commitmentId) {
    resetSession(ctx.session);
    await ctx.reply('Session expired. Please start again from the menu.', {
      reply_markup: backToMenuKeyboard(),
    });
    return;
  }

  const challenge = await getChallengeById(db, challengeId);
  if (!challenge) {
    resetSession(ctx.session);
    await ctx.reply('Challenge not found.', { reply_markup: backToMenuKeyboard() });
    return;
  }

  if (!isValidDateString(logDate)) {
    const today = todayEAT();
    await ctx.reply(
      `Invalid date format. Please enter \`YYYY-MM-DD\` (e.g., \`${today}\`).`,
      {
        parse_mode: 'Markdown',
        reply_markup: logSelectDateKeyboard(today, addDays(today, -1), addDays(today, -2)),
      }
    );
    return;
  }

  const today = todayEAT();
  if (logDate > today) {
    await ctx.reply(
      `You cannot log reading for a future date (${logDate}). Today in EAT is ${today}.`,
      {
        reply_markup: logSelectDateKeyboard(today, addDays(today, -1), addDays(today, -2)),
      }
    );
    return;
  }

  if (logDate < challenge.start_date) {
    await ctx.reply(
      `Date cannot be before the challenge start date (${challenge.start_date}).`,
      {
        reply_markup: logSelectDateKeyboard(today, addDays(today, -1), addDays(today, -2)),
      }
    );
    return;
  }

  if (challenge.end_date && logDate > challenge.end_date) {
    await ctx.reply(
      `Date cannot be after the challenge end date (${challenge.end_date}).`,
      {
        reply_markup: logSelectDateKeyboard(today, addDays(today, -1), addDays(today, -2)),
      }
    );
    return;
  }

  const existing = await getByKey(db, membershipId, commitmentId, logDate);
  ctx.session.draft.logDate = logDate;
  ctx.session.draft.existingPages = existing ? existing.pages_read : null;
  ctx.session.step = 'enter_pages';

  const existingHint = existing
    ? `\n\nℹ️ _You already logged *${existing.pages_read} pages* for this book on ${logDate}. Entering a new number will update it._`
    : '';

  const text =
    `📄 *Enter Pages Read*\n\n` +
    `How many pages did you read on \`${logDate}\`? (Enter \`0\` or a positive whole number)` +
    existingHint;

  const opts = { parse_mode: 'Markdown' as const, reply_markup: cancelKeyboard() };
  if (useEdit) {
    await safeEditMessageText(ctx, text, opts);
  } else {
    await ctx.reply(text, opts);
  }
}

async function promptNoteStep(ctx: BotContext): Promise<void> {
  ctx.session.step = 'enter_note';
  await ctx.reply(
    `📝 *Takeaway Note (Optional)*\n\nEnter a short one-sentence note about what you read, or tap *Skip Note*:`,
    { parse_mode: 'Markdown', reply_markup: logSkipNoteKeyboard() }
  );
}

async function promptConfirmStep(
  ctx: BotContext,
  db: DbClient,
  useEdit: boolean
): Promise<void> {
  ctx.session.step = 'confirm';
  const challengeId = ctx.session.draft.challengeId;
  const challenge = challengeId ? await getChallengeById(db, challengeId) : null;
  const text = formatLogDraftSummary(challenge?.name ?? 'Challenge', ctx.session.draft);
  const opts = {
    parse_mode: 'Markdown' as const,
    reply_markup: logConfirmKeyboard(),
  };

  if (useEdit) {
    await safeEditMessageText(ctx, text, opts);
  } else {
    await ctx.reply(text, opts);
  }
}

async function handleLogConfirm(ctx: BotContext, db: DbClient): Promise<void> {
  const user = await ensureUser(ctx, db);
  if (!user) return;

  const { challengeId, commitmentId, bookTitle, logDate, pagesRead, note } =
    ctx.session.draft;
  if (
    ctx.session.flow !== 'log_reading' ||
    !challengeId ||
    !commitmentId ||
    !logDate ||
    pagesRead === undefined
  ) {
    await safeAnswerCallback(ctx, 'Session expired. Please start again.');
    resetSession(ctx.session);
    return;
  }

  try {
    const [result, challenge] = await Promise.all([
      logReading(db, {
        userId: user.id,
        challengeId,
        commitmentId,
        logDate,
        pagesRead,
        note: note ?? null,
      }),
      getChallengeById(db, challengeId),
    ]);
    resetSession(ctx.session);
    await safeAnswerCallback(ctx, 'Reading log saved!');

    await safeEditMessageText(
      ctx,
      formatLogSavedSummary(
        challenge?.name ?? 'Challenge',
        bookTitle ?? 'Book',
        logDate,
        pagesRead,
        note ?? null,
        result
      ),
      {
        parse_mode: 'Markdown',
        reply_markup: logDoneKeyboard(challengeId),
      }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to save reading log.';
    await safeAnswerCallback(ctx, msg);
  }
}

async function handleMembersList(
  ctx: BotContext,
  db: DbClient,
  challengeId: number
): Promise<void> {
  const user = await ensureUser(ctx, db);
  if (!user) return;

  const [challenge, membership] = await Promise.all([
    getChallengeById(db, challengeId),
    findByChallengeAndUser(db, challengeId, user.id),
  ]);
  if (!challenge) {
    await safeAnswerCallback(ctx, 'Challenge not found.');
    return;
  }

  if (!membership || membership.status !== 'approved') {
    await safeAnswerCallback(ctx, 'Only approved members can view member reading logs.');
    return;
  }

  await safeAnswerCallback(ctx);
  const members = await listChallengeMembersProgress(db, challengeId);

  const text =
    `👥 *Members — ${escapeMarkdown(challenge.name)}*\n\n` +
    `Select a member to view their books and reading logs:`;

  await safeEditMessageText(ctx, text, {
    parse_mode: 'Markdown',
    reply_markup: challengeMembersKeyboard(challengeId, members),
  });
}

async function handleMemberReading(
  ctx: BotContext,
  db: DbClient,
  challengeId: number,
  membershipId: number
): Promise<void> {
  const user = await ensureUser(ctx, db);
  if (!user) return;

  const viewerMembership = await findByChallengeAndUser(db, challengeId, user.id);
  if (!viewerMembership || viewerMembership.status !== 'approved') {
    await safeAnswerCallback(ctx, 'Only approved members can view member reading logs.');
    return;
  }

  const details = await getMemberReadingDetails(db, challengeId, membershipId);
  if (!details) {
    await safeAnswerCallback(ctx, 'Member not found.');
    return;
  }

  await safeAnswerCallback(ctx);
  await safeEditMessageText(ctx, formatMemberReadingDetails(details), {
    parse_mode: 'Markdown',
    reply_markup: memberReadingKeyboard(challengeId),
  });
}

async function handleLogText(
  ctx: BotContext,
  db: DbClient,
  next: NextFunction
): Promise<void> {
  if (ctx.session.flow !== 'log_reading') {
    await next();
    return;
  }

  const rawText = ctx.message?.text;
  if (!rawText) {
    await next();
    return;
  }

  const text = sanitizeText(rawText);
  if (text.startsWith('/')) {
    await next();
    return;
  }

  switch (ctx.session.step) {
    case 'select_date': {
      await validateAndSetDate(ctx, db, text, false);
      return;
    }

    case 'enter_pages': {
      const pages = parseIntInRange(text, 0, 50_000);
      if (pages === null) {
        await ctx.reply('Please enter a whole number between 0 and 50,000 (e.g., 0, 20, 35).', {
          reply_markup: cancelKeyboard(),
        });
        return;
      }
      ctx.session.draft.pagesRead = pages;
      await promptNoteStep(ctx);
      return;
    }

    case 'enter_note': {
      if (text.length > 300) {
        await ctx.reply('Please keep your note under 300 characters.', {
          reply_markup: logSkipNoteKeyboard(),
        });
        return;
      }
      ctx.session.draft.note = text || null;
      await promptConfirmStep(ctx, db, false);
      return;
    }

    default:
      await ctx.reply('Please use the inline buttons above or tap Cancel.', {
        reply_markup: cancelKeyboard(),
      });
  }
}

export function registerLogHandlers(bot: Bot<BotContext>, db: DbClient): void {
  bot.callbackQuery('menu_log_reading', (ctx) => startLogReading(ctx, db));

  bot.callbackQuery(/^log_ch:(\d+)$/, async (ctx) => {
    await handleSelectChallenge(ctx, db, Number(ctx.match[1]));
  });

  bot.callbackQuery(/^log_book:(\d+)$/, async (ctx) => {
    if (ctx.session.flow !== 'log_reading' || !ctx.session.draft.membershipId) {
      await safeAnswerCallback(ctx, 'Session expired. Please start again.');
      return;
    }
    const commitmentId = Number(ctx.match[1]);
    const commitments = await listCommitmentsByMembership(
      db,
      ctx.session.draft.membershipId
    );
    const chosen = commitments.find((c) => c.id === commitmentId);
    if (!chosen) {
      await safeAnswerCallback(ctx, 'Book commitment not found.');
      return;
    }

    ctx.session.draft.commitmentId = chosen.id;
    ctx.session.draft.bookTitle = chosen.book_title;
    await safeAnswerCallback(ctx);
    await promptDateStep(ctx, true);
  });

  bot.callbackQuery(/^log_date:(\d{4}-\d{2}-\d{2})$/, async (ctx) => {
    if (ctx.session.flow !== 'log_reading') {
      await safeAnswerCallback(ctx, 'Session expired. Please start again.');
      return;
    }
    const logDate = ctx.match[1];
    if (!logDate) {
      await safeAnswerCallback(ctx, 'Invalid date.');
      return;
    }
    await safeAnswerCallback(ctx);
    await validateAndSetDate(ctx, db, logDate, true);
  });

  bot.callbackQuery('log_skip_note', async (ctx) => {
    if (ctx.session.flow !== 'log_reading') {
      await safeAnswerCallback(ctx, 'Session expired. Please start again.');
      return;
    }
    ctx.session.draft.note = null;
    await safeAnswerCallback(ctx);
    await promptConfirmStep(ctx, db, true);
  });

  bot.callbackQuery('log_confirm', (ctx) => handleLogConfirm(ctx, db));

  bot.callbackQuery(/^members_list:(\d+)$/, async (ctx) => {
    await handleMembersList(ctx, db, Number(ctx.match[1]));
  });

  bot.callbackQuery(/^member_reading:(\d+):(\d+)$/, async (ctx) => {
    await handleMemberReading(
      ctx,
      db,
      Number(ctx.match[1]),
      Number(ctx.match[2])
    );
  });

  bot.on('message:text', (ctx, next) => handleLogText(ctx, db, next));
}
