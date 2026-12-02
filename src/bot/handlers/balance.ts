// Handler: view balances (what I owe / owed to me).
import type { Bot } from 'grammy';
import { getBalances, getUserBalances } from '../../core/services/balance';
import { formatBalancesSummary, formatSingleChallengeBalance } from '../format';
import { balancesKeyboard } from '../keyboards';
import { resetSession, type BotContext } from '../session';
import { ensureUser, safeAnswerCallback, safeEditMessageText } from './start';

export async function handleMyBalances(ctx: BotContext): Promise<void> {
  await safeAnswerCallback(ctx);

  const user = ensureUser(ctx);
  if (!user) return;

  resetSession(ctx.session);
  const balances = getUserBalances(user.id);
  await safeEditMessageText(ctx, formatBalancesSummary(balances), {
    parse_mode: 'Markdown',
    reply_markup: balancesKeyboard(),
  });
}

export async function handleChallengeBalance(
  ctx: BotContext,
  challengeId: number
): Promise<void> {
  const user = ensureUser(ctx);
  if (!user) return;

  const balance = getBalances(challengeId, user.id);
  if (!balance) {
    await safeAnswerCallback(ctx, 'Balance unavailable for this challenge.');
    return;
  }

  await safeAnswerCallback(ctx);
  await safeEditMessageText(
    ctx,
    `💰 *Challenge Balance*\n\n${formatSingleChallengeBalance(balance)}`,
    {
      parse_mode: 'Markdown',
      reply_markup: balancesKeyboard(challengeId),
    }
  );
}

export function registerBalanceHandlers(bot: Bot<BotContext>): void {
  bot.callbackQuery('menu_my_balances', handleMyBalances);

  bot.callbackQuery(/^balance_challenge:(\d+)$/, async (ctx) => {
    await handleChallengeBalance(ctx, Number(ctx.match[1]));
  });
}
