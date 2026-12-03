// Handler: browse public challenges, join commitment flow, and owner approval.
import type { Bot, NextFunction } from 'grammy';
import type { DbClient } from '../../core/db';
import { countPublic, getById as getChallengeById, listPublic } from '../../core/models/challenge';
import { listByMembership, type CommitmentInput } from '../../core/models/commitment';
import { findByChallengeAndUser, listByChallenge } from '../../core/models/membership';
import { findById as findUserById } from '../../core/models/user';
import { getChallengeDetails, getChallengeRules } from '../../core/services/challenge';
import {
  reviewJoinRequest,
  submitJoinRequest,
  validateCommitments,
} from '../../core/services/commitment';
import { setInitialCommitmentsForApprovedMember } from '../../core/services/reading-log';
import {
  escapeMarkdown,
  formatChallengeSummary,
  formatCommitmentsReview,
  formatOwnerJoinNotification,
  formatRulesList,
} from '../format';
import {
  backToMenuKeyboard,
  browseChallengesKeyboard,
  cancelKeyboard,
  joinChallengeDetailKeyboard,
  ownerReviewKeyboard,
  reviewCommitmentsKeyboard,
  skipAuthorKeyboard,
} from '../keyboards';
import { resetSession, type BotContext } from '../session';
import {
  ensureUser,
  parseIntInRange,
  safeAnswerCallback,
  safeEditMessageText,
  sanitizeText,
} from './start';

const PAGE_SIZE = 5;

async function showBrowsePage(
  ctx: BotContext,
  db: DbClient,
  page: number,
  useEdit: boolean
): Promise<void> {
  const total = await countPublic(db);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.max(0, Math.min(page, totalPages - 1));
  const challenges = await listPublic(db, PAGE_SIZE, safePage * PAGE_SIZE);

  const text =
    challenges.length > 0
      ? `🔍 *Public Challenges* (Page ${safePage + 1}/${totalPages})\n\nSelect a challenge to view details and request to join:`
      : `🔍 *Public Challenges*\n\nNo public active challenges yet. Create one or join via an invite link!`;

  const opts = {
    parse_mode: 'Markdown' as const,
    reply_markup: browseChallengesKeyboard(challenges, safePage, totalPages),
  };

  if (useEdit) {
    await safeEditMessageText(ctx, text, opts);
  } else {
    await ctx.reply(text, opts);
  }
}

async function showJoinChallengeDetail(
  ctx: BotContext,
  db: DbClient,
  challengeId: number,
  useEdit = true
): Promise<void> {
  await safeAnswerCallback(ctx);

  const user = await ensureUser(ctx, db);
  if (!user) return;

  const details = await getChallengeDetails(db, challengeId);
  if (!details) {
    await safeEditMessageText(ctx, 'Challenge not found.', {
      reply_markup: backToMenuKeyboard(),
    });
    return;
  }

  const membership = await findByChallengeAndUser(db, challengeId, user.id);
  let statusNote = '';
  let canRequestJoin = details.challenge.status === 'active';

  if (membership?.status === 'approved') {
    statusNote = `\n\n✅ _You are already an approved member of this challenge._`;
    canRequestJoin = false;
  } else if (membership?.status === 'pending') {
    statusNote = `\n\n⏳ _Your join request is pending owner approval._`;
    canRequestJoin = false;
  } else if (details.challenge.status !== 'active') {
    statusNote = `\n\n🚫 _This challenge is ${details.challenge.status}._`;
    canRequestJoin = false;
  }

  const opts = {
    parse_mode: 'Markdown' as const,
    reply_markup: joinChallengeDetailKeyboard(challengeId, canRequestJoin, true),
  };

  if (useEdit) {
    await safeEditMessageText(ctx, formatChallengeSummary(details) + statusNote, opts);
  } else {
    await ctx.reply(formatChallengeSummary(details) + statusNote, opts);
  }
}

async function promptBookTitle(
  ctx: BotContext,
  db: DbClient,
  useEdit = false
): Promise<void> {
  const count = ctx.session.draft.commitments?.length ?? 0;
  ctx.session.step = 'enter_book_title';
  ctx.session.draft.currentBook = {};

  const challengeId = ctx.session.draft.challengeId;
  const rules = challengeId ? await getChallengeRules(db, challengeId) : [];
  const rulesHeader =
    count === 0 && rules.length > 0
      ? `*Challenge Rules:*\n${formatRulesList(rules)}\n\n`
      : '';

  const text =
    `📖 *Book #${count + 1} — Title*\n\n` +
    rulesHeader +
    `Enter the title of the book you want to commit to:`;

  const opts = { parse_mode: 'Markdown' as const, reply_markup: cancelKeyboard() };
  if (useEdit) {
    await safeEditMessageText(ctx, text, opts);
  } else {
    await ctx.reply(text, opts);
  }
}

async function promptBookAuthor(ctx: BotContext): Promise<void> {
  ctx.session.step = 'enter_book_author';
  const title = ctx.session.draft.currentBook?.bookTitle ?? 'this book';
  await ctx.reply(
    `✍️ *Author (Optional)*\n\nWho wrote *${escapeMarkdown(title)}*? Type the author's name or tap *Skip Author*:`,
    { parse_mode: 'Markdown', reply_markup: skipAuthorKeyboard() }
  );
}

async function promptTotalPages(ctx: BotContext, useEdit = false): Promise<void> {
  ctx.session.step = 'enter_total_pages';
  const title = ctx.session.draft.currentBook?.bookTitle ?? 'this book';
  const text = `📄 *Total Pages*\n\nHow many total pages does *${escapeMarkdown(title)}* have?`;
  const opts = { parse_mode: 'Markdown' as const, reply_markup: cancelKeyboard() };

  if (useEdit) {
    await safeEditMessageText(ctx, text, opts);
  } else {
    await ctx.reply(text, opts);
  }
}

async function promptPagesPerDay(ctx: BotContext): Promise<void> {
  ctx.session.step = 'enter_pages_per_day';
  const title = ctx.session.draft.currentBook?.bookTitle ?? 'this book';
  await ctx.reply(
    `🎯 *Daily Pace (Pages/Day)*\n\nHow many pages per day will you commit to read for *${escapeMarkdown(title)}*?`,
    { parse_mode: 'Markdown', reply_markup: cancelKeyboard() }
  );
}

async function showCommitmentsReview(
  ctx: BotContext,
  db: DbClient,
  useEdit = false
): Promise<void> {
  ctx.session.step = 'review_commitments';
  const challengeId = ctx.session.draft.challengeId;
  const [challenge, rules] = challengeId
    ? await Promise.all([
        getChallengeById(db, challengeId),
        getChallengeRules(db, challengeId),
      ])
    : [null, []];
  const commitments = ctx.session.draft.commitments ?? [];
  const isSetup = ctx.session.draft.mode === 'initial_setup';
  const validation = validateCommitments(rules, commitments);

  const text = formatCommitmentsReview(
    challenge?.name ?? 'Challenge',
    commitments,
    validation
  );
  const opts = {
    parse_mode: 'Markdown' as const,
    reply_markup: reviewCommitmentsKeyboard(commitments.length, isSetup),
  };

  if (useEdit) {
    await safeEditMessageText(ctx, text, opts);
  } else {
    await ctx.reply(text, opts);
  }
}

async function startJoinFlow(
  ctx: BotContext,
  db: DbClient,
  challengeId: number
): Promise<void> {
  const user = await ensureUser(ctx, db);
  if (!user) return;

  const challenge = await getChallengeById(db, challengeId);
  if (!challenge || challenge.status !== 'active') {
    await safeAnswerCallback(ctx, 'Challenge is not available to join.');
    return;
  }

  const existing = await findByChallengeAndUser(db, challengeId, user.id);
  if (existing?.status === 'approved') {
    await safeAnswerCallback(ctx, 'You are already a member!');
    return;
  }
  if (existing?.status === 'pending') {
    await safeAnswerCallback(ctx, 'Your join request is already pending.');
    return;
  }

  const inviteToken =
    typeof ctx.session.draft.inviteToken === 'string'
      ? ctx.session.draft.inviteToken
      : undefined;

  resetSession(ctx.session);
  ctx.session.flow = 'join_challenge';
  ctx.session.draft = {
    challengeId,
    inviteToken,
    mode: 'join_request',
    commitments: [],
    currentBook: {},
  };

  await safeAnswerCallback(ctx);
  await promptBookTitle(ctx, db, true);
}

async function startInitialBooksSetup(
  ctx: BotContext,
  db: DbClient,
  challengeId: number
): Promise<void> {
  const user = await ensureUser(ctx, db);
  if (!user) return;

  const membership = await findByChallengeAndUser(db, challengeId, user.id);
  if (!membership || membership.status !== 'approved') {
    await safeAnswerCallback(ctx, 'You must be an approved member first.');
    return;
  }
  const existingCommitments = await listByMembership(db, membership.id);
  if (existingCommitments.length > 0) {
    await safeAnswerCallback(ctx, 'Your books are already set up.');
    return;
  }

  resetSession(ctx.session);
  ctx.session.flow = 'join_challenge';
  ctx.session.draft = {
    challengeId,
    mode: 'initial_setup',
    commitments: [],
    currentBook: {},
  };

  await safeAnswerCallback(ctx);
  await promptBookTitle(ctx, db, true);
}

async function handleJoinSubmit(ctx: BotContext, db: DbClient): Promise<void> {
  const user = await ensureUser(ctx, db);
  if (!user) return;

  if (ctx.session.flow !== 'join_challenge' || !ctx.session.draft.challengeId) {
    await safeAnswerCallback(ctx, 'Session expired. Please start again.');
    return;
  }

  const challengeId = ctx.session.draft.challengeId;
  const commitments = ctx.session.draft.commitments ?? [];
  const isSetup = ctx.session.draft.mode === 'initial_setup';

  if (isSetup) {
    const setupRes = await setInitialCommitmentsForApprovedMember(
      db,
      challengeId,
      user.id,
      commitments
    );
    if (!setupRes.ok) {
      await safeAnswerCallback(ctx, 'Commitment does not meet rules.');
      const reasonsText = setupRes.reasons.map((r) => `• ${escapeMarkdown(r)}`).join('\n');
      await ctx.reply(
        `❌ *Cannot save books:*\n${reasonsText}\n\nPlease add or adjust your books below:`,
        {
          parse_mode: 'Markdown',
          reply_markup: reviewCommitmentsKeyboard(commitments.length, true),
        }
      );
      return;
    }

    const challenge = await getChallengeById(db, challengeId);
    resetSession(ctx.session);
    await safeAnswerCallback(ctx, 'Books saved!');
    await safeEditMessageText(
      ctx,
      `✅ *Books Saved!*\n\nYour commitment for *${escapeMarkdown(challenge?.name ?? 'Challenge')}* is ready. Use *Log Reading* from the main menu whenever you read!`,
      { parse_mode: 'Markdown', reply_markup: backToMenuKeyboard() }
    );
    return;
  }

  const inviteToken =
    typeof ctx.session.draft.inviteToken === 'string'
      ? ctx.session.draft.inviteToken
      : undefined;

  const result = await submitJoinRequest(
    db,
    challengeId,
    user.id,
    commitments,
    inviteToken
  );
  if (!result.ok) {
    await safeAnswerCallback(ctx, 'Commitment does not meet rules.');
    const reasonsText = result.reasons.map((r) => `• ${escapeMarkdown(r)}`).join('\n');
    await ctx.reply(
      `❌ *Cannot submit join request:*\n${reasonsText}\n\nPlease add or adjust your books below:`,
      {
        parse_mode: 'Markdown',
        reply_markup: reviewCommitmentsKeyboard(commitments.length, false),
      }
    );
    return;
  }

  const challenge = await getChallengeById(db, challengeId);
  resetSession(ctx.session);
  await safeAnswerCallback(ctx, 'Join request sent!');

  await safeEditMessageText(
    ctx,
    `⏳ *Join Request Sent!*\n\n` +
      `Your commitment for *${escapeMarkdown(challenge?.name ?? 'Challenge')}* has been validated and sent to the challenge owner for approval.`,
    { parse_mode: 'Markdown', reply_markup: backToMenuKeyboard() }
  );

  if (challenge) {
    const owner = await findUserById(db, challenge.owner_id);
    if (owner && owner.telegram_id !== user.telegram_id) {
      try {
        await ctx.api.sendMessage(
          owner.telegram_id,
          formatOwnerJoinNotification(challenge.name, user, result.commitments),
          {
            parse_mode: 'Markdown',
            reply_markup: ownerReviewKeyboard(result.membership.id),
          }
        );
      } catch (err) {
        console.error('[Lanbeb] Failed to notify challenge owner:', err);
      }
    }
  }
}

async function handleOwnerDecision(
  ctx: BotContext,
  db: DbClient,
  membershipId: number,
  decision: 'approved' | 'rejected'
): Promise<void> {
  const owner = await ensureUser(ctx, db);
  if (!owner) return;

  try {
    const res = await reviewJoinRequest(db, membershipId, owner.id, decision);
    const label = decision === 'approved' ? '✅ Approved' : '❌ Rejected';
    await safeAnswerCallback(ctx, label);

    await safeEditMessageText(
      ctx,
      `${formatOwnerJoinNotification(res.challenge.name, res.applicant, res.commitments)}\n\n*Decision:* ${label}`,
      { parse_mode: 'Markdown' }
    );

    if (res.applicant) {
      const applicantMsg =
        decision === 'approved'
          ? `🎉 *Approved!* You are now a member of *${escapeMarkdown(res.challenge.name)}*.\n\nUse *Log Reading* from the main menu to track your daily pages!`
          : `❌ Your request to join *${escapeMarkdown(res.challenge.name)}* was declined by the owner.`;
      try {
        await ctx.api.sendMessage(res.applicant.telegram_id, applicantMsg, {
          parse_mode: 'Markdown',
          reply_markup: backToMenuKeyboard(),
        });
      } catch (err) {
        console.error('[Lanbeb] Failed to notify applicant:', err);
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to review request.';
    await safeAnswerCallback(ctx, msg);
  }
}

async function handlePendingList(
  ctx: BotContext,
  db: DbClient,
  challengeId: number
): Promise<void> {
  const owner = await ensureUser(ctx, db);
  if (!owner) return;

  const challenge = await getChallengeById(db, challengeId);
  if (!challenge || challenge.owner_id !== owner.id) {
    await safeAnswerCallback(ctx, 'Only the challenge owner can view pending requests.');
    return;
  }

  const pending = await listByChallenge(db, challengeId, 'pending');
  await safeAnswerCallback(ctx);

  if (pending.length === 0) {
    await ctx.reply(`No pending join requests for *${escapeMarkdown(challenge.name)}*.`, {
      parse_mode: 'Markdown',
      reply_markup: backToMenuKeyboard(),
    });
    return;
  }

  for (const membership of pending) {
    const [applicant, commitments] = await Promise.all([
      findUserById(db, membership.user_id),
      listByMembership(db, membership.id),
    ]);
    await ctx.reply(
      formatOwnerJoinNotification(challenge.name, applicant, commitments),
      {
        parse_mode: 'Markdown',
        reply_markup: ownerReviewKeyboard(membership.id),
      }
    );
  }
}

async function handleJoinText(
  ctx: BotContext,
  db: DbClient,
  next: NextFunction
): Promise<void> {
  if (ctx.session.flow !== 'join_challenge') {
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

  const currentBook = (ctx.session.draft.currentBook ??= {});

  switch (ctx.session.step) {
    case 'enter_book_title': {
      if (text.length < 1 || text.length > 150) {
        await ctx.reply('Please enter a book title (1–150 characters).', {
          reply_markup: cancelKeyboard(),
        });
        return;
      }
      currentBook.bookTitle = text;
      await promptBookAuthor(ctx);
      return;
    }

    case 'enter_book_author': {
      if (text.length < 1 || text.length > 100) {
        await ctx.reply('Author name must be 1–100 characters, or tap Skip Author.', {
          reply_markup: skipAuthorKeyboard(),
        });
        return;
      }
      currentBook.bookAuthor = text;
      await promptTotalPages(ctx);
      return;
    }

    case 'enter_total_pages': {
      const pages = parseIntInRange(text, 1, 50_000);
      if (pages === null) {
        await ctx.reply('Please enter a whole number for total pages (1–50,000).', {
          reply_markup: cancelKeyboard(),
        });
        return;
      }
      currentBook.totalPages = pages;
      await promptPagesPerDay(ctx);
      return;
    }

    case 'enter_pages_per_day': {
      const pace = parseIntInRange(text, 1, 10_000);
      if (pace === null) {
        await ctx.reply('Please enter a whole number for pages per day (1–10,000).', {
          reply_markup: cancelKeyboard(),
        });
        return;
      }
      if (!currentBook.bookTitle || !currentBook.totalPages) {
        await promptBookTitle(ctx, db);
        return;
      }

      const commitment: CommitmentInput = {
        bookTitle: currentBook.bookTitle,
        bookAuthor: currentBook.bookAuthor ?? null,
        totalPages: currentBook.totalPages,
        pagesPerDay: pace,
      };
      ctx.session.draft.commitments = [...(ctx.session.draft.commitments ?? []), commitment];
      ctx.session.draft.currentBook = {};
      await showCommitmentsReview(ctx, db);
      return;
    }

    default:
      await ctx.reply('Please use the inline buttons above or tap Cancel.', {
        reply_markup: cancelKeyboard(),
      });
  }
}

export function registerJoinHandlers(bot: Bot<BotContext>, db: DbClient): void {
  bot.callbackQuery('menu_browse_challenges', async (ctx) => {
    await safeAnswerCallback(ctx);
    await showBrowsePage(ctx, db, 0, true);
  });

  bot.callbackQuery(/^browse_page:(\d+)$/, async (ctx) => {
    await safeAnswerCallback(ctx);
    await showBrowsePage(ctx, db, Number(ctx.match[1]), true);
  });

  bot.callbackQuery(/^join_view:(\d+)$/, async (ctx) => {
    await showJoinChallengeDetail(ctx, db, Number(ctx.match[1]));
  });

  bot.callbackQuery(/^join_start:(\d+)$/, async (ctx) => {
    await startJoinFlow(ctx, db, Number(ctx.match[1]));
  });

  bot.callbackQuery(/^join_setup_books:(\d+)$/, async (ctx) => {
    await startInitialBooksSetup(ctx, db, Number(ctx.match[1]));
  });

  bot.callbackQuery('join_skip_author', async (ctx) => {
    if (ctx.session.flow !== 'join_challenge') {
      await safeAnswerCallback(ctx, 'Session expired. Please start again.');
      return;
    }
    if (ctx.session.draft.currentBook) {
      ctx.session.draft.currentBook.bookAuthor = null;
    }
    await safeAnswerCallback(ctx);
    await promptTotalPages(ctx, true);
  });

  bot.callbackQuery('join_add_book', async (ctx) => {
    if (ctx.session.flow !== 'join_challenge') {
      await safeAnswerCallback(ctx, 'Session expired. Please start again.');
      return;
    }
    await safeAnswerCallback(ctx);
    await promptBookTitle(ctx, db, true);
  });

  bot.callbackQuery('join_remove_last', async (ctx) => {
    if (ctx.session.flow !== 'join_challenge') {
      await safeAnswerCallback(ctx, 'Session expired. Please start again.');
      return;
    }
    const list = ctx.session.draft.commitments ?? [];
    if (list.length > 0) {
      ctx.session.draft.commitments = list.slice(0, -1);
      await safeAnswerCallback(ctx, 'Removed last book.');
    } else {
      await safeAnswerCallback(ctx, 'No books to remove.');
    }
    await showCommitmentsReview(ctx, db, true);
  });

  bot.callbackQuery('join_submit', (ctx) => handleJoinSubmit(ctx, db));

  bot.callbackQuery(/^join_approve:(\d+)$/, async (ctx) => {
    await handleOwnerDecision(ctx, db, Number(ctx.match[1]), 'approved');
  });

  bot.callbackQuery(/^join_reject:(\d+)$/, async (ctx) => {
    await handleOwnerDecision(ctx, db, Number(ctx.match[1]), 'rejected');
  });

  bot.callbackQuery(/^join_pending_list:(\d+)$/, async (ctx) => {
    await handlePendingList(ctx, db, Number(ctx.match[1]));
  });

  bot.on('message:text', (ctx, next) => handleJoinText(ctx, db, next));
}
