// Handler: view balances (what I owe / owed to me).
import type { Bot } from 'grammy';
import { getBalances, getUserBalances } from '../../core/services/balance';
import { formatBalancesSummary, formatSingleChallengeBalance } from '../format';
import { backToMenuKeyboard, balancesKeyboard } from '../keyboards';
import { resetSession, type BotContext } from '../session';
import { ensureUser } from './start';

export async function handleMyBalances(ctx: BotContext): Promise<void> {
  if (ctx.callbackQuery) {
    await ctx.answerCallbackQuery();
  }

  const user = ensureUser(ctx);
  if (!user) return;

  resetSession(ctx.session);
  const balances = getUserBalances(user.id);
  const text = formatBalancesSummary(balances);
  const opts = {
    parse_mode: 'Markdown' as const,
    reply_markup: balancesKeyboard(),
  };

  if (ctx.callbackQuery) {
    await ctx.editMessageText(text, opts);
  } else {
    await ctx.reply(text, opts);
  }
}

export async function handleChallengeBalance(
  ctx: BotContext,
  challengeId: number
): Promise<void> {
  const user = ensureUser(ctx);
  if (!user) return;

  const balance = getBalances(challengeId, user.id);
  if (!balance) {
    if (ctx.callbackQuery) {
      await ctx.answerCallbackQuery('Balance unavailable for this challenge.');
    }
    return;
  }

  if (ctx.callbackQuery) {
    await ctx.answerCallbackQuery();
  }

  const text = `💰 *Challenge Balance*\n\n${formatSingleChallengeBalance(balance)}`;
  const opts = {
    parse_mode: 'Markdown' as const,
    reply_markup: balancesKeyboard(challengeId) ?? backToMenuKeyboard(),
  };

  if (ctx.callbackQuery) {
    await ctx.editMessageText(text, opts);
  } else {
    await ctx.reply(text, opts);
  }
}

export function registerBalanceHandlers(bot: Bot<BotContext>): void {
  bot.callbackQuery('menu_my_balances', handleMyBalances);

  bot.callbackQuery(/^balance_challenge:(\d+)$/, async (ctx) => {
    await handleChallengeBalance(ctx, Number(ctx.match[1]));
  });
}
