// Bot instance creation and middleware registration.
import { Bot, session } from 'grammy';
import { registerBalanceHandlers } from './handlers/balance';
import { registerChallengeHandlers } from './handlers/challenge';
import { registerJoinHandlers } from './handlers/join';
import { registerLogHandlers } from './handlers/log';
import { handleCancel, handleMainMenu, handleStart } from './handlers/start';
import { initialSession, type BotContext } from './session';

export function createBot(token: string): Bot<BotContext> {
  const bot = new Bot<BotContext>(token);

  // In-memory session middleware
  bot.use(
    session({
      initial: initialSession,
    })
  );

  // Global /start command
  bot.command('start', handleStart);

  // Menu navigation callbacks
  bot.callbackQuery('menu_main', handleMainMenu);
  bot.callbackQuery('flow_cancel', handleCancel);

  // Stage 3: challenge creation, viewing, invite links
  registerChallengeHandlers(bot);

  // Stage 4: browse challenges, join flow, owner approval
  registerJoinHandlers(bot);

  // Stage 5: log reading and view members' reading
  registerLogHandlers(bot);

  // Stage 6: view penalty balances
  registerBalanceHandlers(bot);

  return bot;
}
