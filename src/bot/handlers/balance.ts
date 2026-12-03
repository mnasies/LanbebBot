// Handler: view balances (what I owe / owed to me).
import type { Bot } from 'grammy';
import type { DbClient } from '../../core/db';
import { getBalances, getUserBalances } from '../../core/services/balance';
import { formatBalancesSummary, formatSingleChallengeBalance } from '../format';
import { balancesKeyboard } from '../keyboards';
import { resetSession, type BotContext } from '../session';
import { ensureUser, safeAnswerCallback, safeEditMessageText } from './start';

export async function handleMyBalances(
  ctx: BotContext,
  db: DbClient
): Promise<void> {
  await safeAnswerCallback(ctx);

  const user = await ensureUser(ctx, db);
  if (!user) return;

  resetSession(ctx.session);
  const balances = await getUserBalances(db, user.id);
  await safeEditMessageText(ctx, formatBalancesSummary(balances), {
    parse_mode: 'Markdown',
    reply_markup: balancesKeyboard(),
  });
}

export async function handleChallengeBalance(
  ctx: BotContext,
  db: DbClient,
  challengeId: number
): Promise<void> {
  const user = await ensureUser(ctx, db);
  if (!user) return;

  const balance = await getBalances(db, challengeId, user.id);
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

export function registerBalanceHandlers(bot: Bot<BotContext>, db: DbClient): void {
  bot.callbackQuery('menu_my_balances', (ctx) => handleMyBalances(ctx, db));

  bot.callbackQuery(/^balance_challenge:(\d+)$/, async (ctx) => {
    await handleChallengeBalance(ctx, db, Number(ctx.match[1]));
  });
}
