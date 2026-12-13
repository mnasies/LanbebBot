// Handler: create challenge multi-step flow, challenge viewing, and invite links.
import type { Bot, NextFunction } from 'grammy';
import { addDays, isValidDateString, todayEAT } from '../../core/date';
import type { DbClient } from '../../core/db';
import { listByMembership as listCommitmentsByMembership } from '../../core/models/commitment';
import {
  findByChallengeAndUser,
  listByChallenge,
} from '../../core/models/membership';
import {
  addRules,
  createChallenge,
  createInviteLink,
  getChallengeDetails,
  listChallengesForUser,
  lookupInviteToken,
  type RuleInput,
} from '../../core/services/challenge';
import type { ChallengeVisibility } from '../../core/types';
import {
  escapeMarkdown,
  formatChallengeDraftSummary,
  formatChallengeSummary,
  formatDraftRules,
  formatInviteMessage,
} from '../format';
import {
  backToMenuKeyboard,
  cancelKeyboard,
  challengeCreatedKeyboard,
  challengeDetailKeyboard,
  confirmCreateKeyboard,
  graceKeyboard,
  joinChallengeDetailKeyboard,
  myChallengesKeyboard,
  penaltyKeyboard,
  rulesKeyboard,
  startDateKeyboard,
  visibilityKeyboard,
} from '../keyboards';
import { resetSession, type BotContext } from '../session';
import {
  ensureUser,
  parseIntInRange,
  safeAnswerCallback,
  safeEditMessageText,
  sanitizeText,
} from './start';

async function promptPenaltyStep(ctx: BotContext, useEdit = false): Promise<void> {
  ctx.session.step = 'enter_penalty';
  const text =
    `💰 *Step 2/6: Daily Penalty (ETB)*\n\n` +
    `How many Birr does a member owe each other member per missed day?\n` +
    `Choose a preset or type a positive whole number (1–1,000,000 ETB):`;
  const opts = { parse_mode: 'Markdown' as const, reply_markup: penaltyKeyboard() };
  if (useEdit) {
    await safeEditMessageText(ctx, text, opts);
  } else {
    await ctx.reply(text, opts);
  }
}

async function promptStartDateStep(ctx: BotContext, useEdit = false): Promise<void> {
  ctx.session.step = 'enter_start_date';
  const today = todayEAT();
  const tomorrow = addDays(today, 1);
  const text =
    `📅 *Step 3/6: Start Date (EAT)*\n\n` +
    `When does the challenge start?\n` +
    `Select a button or type a date in \`YYYY-MM-DD\` format:`;
  const opts = {
    parse_mode: 'Markdown' as const,
    reply_markup: startDateKeyboard(today, tomorrow),
  };
  if (useEdit) {
    await safeEditMessageText(ctx, text, opts);
  } else {
    await ctx.reply(text, opts);
  }
}

async function promptGraceStep(ctx: BotContext, useEdit = false): Promise<void> {
  ctx.session.step = 'enter_grace';
  const text =
    `⏳ *Step 4/6: Grace Period (Days)*\n\n` +
    `How many days of grace before a day is evaluated as missed? (0 = strict daily logging)\n` +
    `Choose a preset or type a whole number (0–365):`;
  const opts = { parse_mode: 'Markdown' as const, reply_markup: graceKeyboard() };
  if (useEdit) {
    await safeEditMessageText(ctx, text, opts);
  } else {
    await ctx.reply(text, opts);
  }
}

async function promptVisibilityStep(ctx: BotContext, useEdit = false): Promise<void> {
  ctx.session.step = 'choose_visibility';
  const text =
    `👁 *Step 5/6: Visibility*\n\n` +
    `• *Private:* Only people with an invite link can find & request to join.\n` +
    `• *Public:* Appears in the public Browse Challenges list.`;
  const opts = { parse_mode: 'Markdown' as const, reply_markup: visibilityKeyboard() };
  if (useEdit) {
    await safeEditMessageText(ctx, text, opts);
  } else {
    await ctx.reply(text, opts);
  }
}

async function promptRulesStep(ctx: BotContext, useEdit = false): Promise<void> {
  ctx.session.step = 'configure_rules';
  const rules = ctx.session.draft.rules;
  const text =
    `📏 *Step 6/6: Challenge Rules (Optional)*\n\n` +
    `Current rules:\n${formatDraftRules(rules)}\n\n` +
    `Configure minimum commitment requirements or tap *Continue*:`;
  const opts = { parse_mode: 'Markdown' as const, reply_markup: rulesKeyboard(rules) };
  if (useEdit) {
    await safeEditMessageText(ctx, text, opts);
  } else {
    await ctx.reply(text, opts);
  }
}

async function promptConfirmStep(ctx: BotContext, useEdit = false): Promise<void> {
  ctx.session.step = 'confirm';
  const text = formatChallengeDraftSummary(ctx.session.draft);
  const opts = { parse_mode: 'Markdown' as const, reply_markup: confirmCreateKeyboard() };
  if (useEdit) {
    await safeEditMessageText(ctx, text, opts);
  } else {
    await ctx.reply(text, opts);
  }
}

export async function startCreateChallenge(ctx: BotContext): Promise<void> {
  await safeAnswerCallback(ctx);

  resetSession(ctx.session);
  ctx.session.flow = 'create_challenge';
  ctx.session.step = 'enter_name';
  ctx.session.draft = { rules: {} };

  const text =
    `➕ *Step 1/6: Challenge Name*\n\n` +
    `Send a name for your reading challenge (2–100 characters, e.g., _December Reading Sprint_):`;
  await safeEditMessageText(ctx, text, {
    parse_mode: 'Markdown',
    reply_markup: cancelKeyboard(),
  });
}

export async function handleMyChallenges(
  ctx: BotContext,
  db: DbClient
): Promise<void> {
  await safeAnswerCallback(ctx);

  const user = await ensureUser(ctx, db);
  if (!user) return;

  const challenges = await listChallengesForUser(db, user.id);
  const text =
    challenges.length > 0
      ? `📚 *My Challenges*\n\nSelect a challenge to view details or manage invites:`
      : `📚 *My Challenges*\n\nYou are not in any challenges yet. Create one or browse public challenges!`;

  await safeEditMessageText(ctx, text, {
    parse_mode: 'Markdown',
    reply_markup: myChallengesKeyboard(challenges),
  });
}

export async function handleViewChallenge(
  ctx: BotContext,
  db: DbClient,
  challengeId: number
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

  const isOwner = details.challenge.owner_id === user.id;
  const [pendingList, membership] = await Promise.all([
    isOwner ? listByChallenge(db, challengeId, 'pending') : Promise.resolve([]),
    findByChallengeAndUser(db, challengeId, user.id),
  ]);

  let needsInitialBooks = false;
  if (membership?.status === 'approved') {
    const commitments = await listCommitmentsByMembership(db, membership.id);
    needsInitialBooks = commitments.length === 0;
  }

  await safeEditMessageText(ctx, formatChallengeSummary(details), {
    parse_mode: 'Markdown',
    reply_markup: challengeDetailKeyboard(
      challengeId,
      isOwner,
      pendingList.length,
      needsInitialBooks
    ),
  });
}

export async function handleGenerateInvite(
  ctx: BotContext,
  db: DbClient,
  challengeId: number
): Promise<void> {
  const user = await ensureUser(ctx, db);
  if (!user) return;

  const details = await getChallengeDetails(db, challengeId);
  if (!details) {
    await safeAnswerCallback(ctx, 'Challenge not found.');
    return;
  }

  if (details.challenge.owner_id !== user.id) {
    await safeAnswerCallback(ctx, 'Only the challenge owner can generate invite links.');
    return;
  }

  await safeAnswerCallback(ctx, 'Invite link generated!');

  const invite = await createInviteLink(db, challengeId, user.id);
  const botUsername = ctx.me.username;
  const inviteUrl = `https://t.me/${botUsername}?start=invite_${invite.token}`;

  await ctx.reply(formatInviteMessage(details.challenge.name, inviteUrl), {
    parse_mode: 'Markdown',
    reply_markup: challengeDetailKeyboard(challengeId, true),
  });
}

export async function handleInviteStart(
  ctx: BotContext,
  db: DbClient,
  token: string,
  miniAppUrl?: string
): Promise<void> {
  const result = await lookupInviteToken(db, token);

  if (result.status === 'not_found') {
    resetSession(ctx.session);
    await ctx.reply('❌ This invite link is invalid or no longer exists.', {
      reply_markup: backToMenuKeyboard(),
    });
    return;
  }

  if (result.status === 'expired') {
    resetSession(ctx.session);
    await ctx.reply('⏰ This invite link has expired.', {
      reply_markup: backToMenuKeyboard(),
    });
    return;
  }

  if (result.status === 'max_uses_reached') {
    resetSession(ctx.session);
    await ctx.reply('🚫 This invite link has reached its maximum number of uses.', {
      reply_markup: backToMenuKeyboard(),
    });
    return;
  }

  const user = await ensureUser(ctx, db);
  const { details } = result;
  const existingMembership = user
    ? await findByChallengeAndUser(db, details.challenge.id, user.id)
    : null;

  let statusNote = '';
  let canRequestJoin = true;
  if (existingMembership?.status === 'approved') {
    statusNote = `\n\n✅ _You are already an approved member of this challenge._`;
    canRequestJoin = false;
  } else if (existingMembership?.status === 'pending') {
    statusNote = `\n\n⏳ _Your join request is pending owner approval._`;
    canRequestJoin = false;
  }

  const header = `📩 *You've been invited to join a reading challenge!*\n\n`;
  let appInviteUrl: string | undefined;
  if (miniAppUrl) {
    const url = new URL(miniAppUrl);
    // Pass the invite in the fragment so it stays out of the asset request URL.
    url.hash = new URLSearchParams({ invite: result.invite.token }).toString();
    appInviteUrl = url.href;
  }

  await ctx.reply(header + formatChallengeSummary(details) + statusNote, {
    parse_mode: 'Markdown',
    reply_markup: joinChallengeDetailKeyboard(details.challenge.id, canRequestJoin, false, appInviteUrl),
  });
}

async function handleCreateConfirm(ctx: BotContext, db: DbClient): Promise<void> {
  const user = await ensureUser(ctx, db);
  if (!user) return;

  const { draft } = ctx.session;
  if (
    !draft.name ||
    !draft.penalty_birr ||
    !draft.start_date ||
    draft.grace_period_days === undefined ||
    !draft.visibility
  ) {
    await safeAnswerCallback(ctx, 'Missing challenge details. Please start again.');
    resetSession(ctx.session);
    return;
  }

  const challenge = await createChallenge(db, {
    ownerId: user.id,
    name: draft.name,
    penaltyBirr: draft.penalty_birr,
    startDate: draft.start_date,
    gracePeriodDays: draft.grace_period_days,
    visibility: draft.visibility,
  });

  const ruleInputs: RuleInput[] = [];
  if (draft.rules?.min_books !== undefined) {
    ruleInputs.push({
      ruleType: 'min_books',
      params: { count: draft.rules.min_books },
    });
  }
  if (draft.rules?.min_pages_per_day !== undefined) {
    ruleInputs.push({
      ruleType: 'min_pages_per_day',
      params: { pages: draft.rules.min_pages_per_day },
    });
  }
  if (ruleInputs.length > 0) {
    await addRules(db, challenge.id, ruleInputs);
  }

  resetSession(ctx.session);
  await safeAnswerCallback(ctx, 'Challenge created!');

  const details = await getChallengeDetails(db, challenge.id);
  const summary = details
    ? formatChallengeSummary(details)
    : `📚 *${escapeMarkdown(challenge.name)}*`;

  await safeEditMessageText(ctx, `🎉 *Challenge Created!*\n\n${summary}`, {
    parse_mode: 'Markdown',
    reply_markup: challengeCreatedKeyboard(challenge.id),
  });
}

async function handleCreateText(ctx: BotContext, next: NextFunction): Promise<void> {
  if (ctx.session.flow !== 'create_challenge') {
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
    case 'enter_name': {
      if (text.length < 2 || text.length > 100) {
        await ctx.reply('Please enter a challenge name between 2 and 100 characters.', {
          reply_markup: cancelKeyboard(),
        });
        return;
      }
      ctx.session.draft.name = text;
      await promptPenaltyStep(ctx);
      return;
    }

    case 'enter_penalty': {
      const penalty = parseIntInRange(text, 1, 1_000_000);
      if (penalty === null) {
        await ctx.reply(
          'Penalty must be a positive whole number between 1 and 1,000,000 ETB (0 ETB is not allowed).',
          { reply_markup: penaltyKeyboard() }
        );
        return;
      }
      ctx.session.draft.penalty_birr = penalty;
      await promptStartDateStep(ctx);
      return;
    }

    case 'enter_start_date': {
      if (!isValidDateString(text)) {
        const today = todayEAT();
        const tomorrow = addDays(today, 1);
        await ctx.reply(
          `Invalid date. Please enter a real calendar date in \`YYYY-MM-DD\` format (e.g., \`${today}\`).`,
          {
            parse_mode: 'Markdown',
            reply_markup: startDateKeyboard(today, tomorrow),
          }
        );
        return;
      }
      ctx.session.draft.start_date = text;
      await promptGraceStep(ctx);
      return;
    }

    case 'enter_grace': {
      const grace = parseIntInRange(text, 0, 365);
      if (grace === null) {
        await ctx.reply('Please enter a whole number of grace days between 0 and 365.', {
          reply_markup: graceKeyboard(),
        });
        return;
      }
      ctx.session.draft.grace_period_days = grace;
      await promptVisibilityStep(ctx);
      return;
    }

    case 'enter_rule_min_books': {
      const count = parseIntInRange(text, 1, 50);
      if (count === null) {
        await ctx.reply('Please enter a whole number of books between 1 and 50.', {
          reply_markup: cancelKeyboard(),
        });
        return;
      }
      ctx.session.draft.rules = {
        ...ctx.session.draft.rules,
        min_books: count,
      };
      await promptRulesStep(ctx);
      return;
    }

    case 'enter_rule_min_pages': {
      const pages = parseIntInRange(text, 1, 10_000);
      if (pages === null) {
        await ctx.reply('Please enter a whole number of pages/day between 1 and 10,000.', {
          reply_markup: cancelKeyboard(),
        });
        return;
      }
      ctx.session.draft.rules = {
        ...ctx.session.draft.rules,
        min_pages_per_day: pages,
      };
      await promptRulesStep(ctx);
      return;
    }

    default:
      await ctx.reply('Please use the inline buttons above or tap Cancel.', {
        reply_markup: cancelKeyboard(),
      });
  }
}

export function registerChallengeHandlers(
  bot: Bot<BotContext>,
  db: DbClient
): void {
  bot.callbackQuery('menu_create_challenge', startCreateChallenge);
  bot.callbackQuery('menu_my_challenges', (ctx) => handleMyChallenges(ctx, db));

  bot.callbackQuery(/^challenge_view:(\d+)$/, async (ctx) => {
    await handleViewChallenge(ctx, db, Number(ctx.match[1]));
  });

  bot.callbackQuery(/^challenge_invite:(\d+)$/, async (ctx) => {
    await handleGenerateInvite(ctx, db, Number(ctx.match[1]));
  });

  bot.callbackQuery(/^create_penalty:(\d+)$/, async (ctx) => {
    if (ctx.session.flow !== 'create_challenge') {
      await safeAnswerCallback(ctx, 'Session expired. Start again from the menu.');
      return;
    }
    ctx.session.draft.penalty_birr = Number(ctx.match[1]);
    await safeAnswerCallback(ctx);
    await promptStartDateStep(ctx, true);
  });

  bot.callbackQuery(/^create_date:(\d{4}-\d{2}-\d{2})$/, async (ctx) => {
    if (ctx.session.flow !== 'create_challenge') {
      await safeAnswerCallback(ctx, 'Session expired. Start again from the menu.');
      return;
    }
    const dateStr = ctx.match[1];
    if (!dateStr || !isValidDateString(dateStr)) {
      await safeAnswerCallback(ctx, 'Invalid date.');
      return;
    }
    ctx.session.draft.start_date = dateStr;
    await safeAnswerCallback(ctx);
    await promptGraceStep(ctx, true);
  });

  bot.callbackQuery(/^create_grace:(\d+)$/, async (ctx) => {
    if (ctx.session.flow !== 'create_challenge') {
      await safeAnswerCallback(ctx, 'Session expired. Start again from the menu.');
      return;
    }
    ctx.session.draft.grace_period_days = Number(ctx.match[1]);
    await safeAnswerCallback(ctx);
    await promptVisibilityStep(ctx, true);
  });

  bot.callbackQuery(/^create_vis:(public|private)$/, async (ctx) => {
    if (ctx.session.flow !== 'create_challenge') {
      await safeAnswerCallback(ctx, 'Session expired. Start again from the menu.');
      return;
    }
    ctx.session.draft.visibility = ctx.match[1] as ChallengeVisibility;
    await safeAnswerCallback(ctx);
    await promptRulesStep(ctx, true);
  });

  bot.callbackQuery('create_rule_books', async (ctx) => {
    if (ctx.session.flow !== 'create_challenge') {
      await safeAnswerCallback(ctx, 'Session expired. Start again from the menu.');
      return;
    }
    ctx.session.step = 'enter_rule_min_books';
    await safeAnswerCallback(ctx);
    await safeEditMessageText(
      ctx,
      `📚 *Minimum Books Rule*\n\nEnter the minimum number of books each member must commit to (1–50):`,
      { parse_mode: 'Markdown', reply_markup: cancelKeyboard() }
    );
  });

  bot.callbackQuery('create_rule_pages', async (ctx) => {
    if (ctx.session.flow !== 'create_challenge') {
      await safeAnswerCallback(ctx, 'Session expired. Start again from the menu.');
      return;
    }
    ctx.session.step = 'enter_rule_min_pages';
    await safeAnswerCallback(ctx);
    await safeEditMessageText(
      ctx,
      `📄 *Minimum Pages/Day Rule*\n\nEnter the minimum daily pages target each member must commit to (1–10,000):`,
      { parse_mode: 'Markdown', reply_markup: cancelKeyboard() }
    );
  });

  bot.callbackQuery('create_rules_clear', async (ctx) => {
    if (ctx.session.flow !== 'create_challenge') {
      await safeAnswerCallback(ctx, 'Session expired. Start again from the menu.');
      return;
    }
    ctx.session.draft.rules = {};
    await safeAnswerCallback(ctx, 'Rules cleared.');
    await promptRulesStep(ctx, true);
  });

  bot.callbackQuery('create_rules_done', async (ctx) => {
    if (ctx.session.flow !== 'create_challenge') {
      await safeAnswerCallback(ctx, 'Session expired. Start again from the menu.');
      return;
    }
    await safeAnswerCallback(ctx);
    await promptConfirmStep(ctx, true);
  });

  bot.callbackQuery('create_confirm', (ctx) => handleCreateConfirm(ctx, db));

  bot.on('message:text', handleCreateText);
}
