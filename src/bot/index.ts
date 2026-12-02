// Bot instance creation and middleware registration.
import { Bot, session } from 'grammy';
import type { BotContext } from './session';
import { initialSession } from './session';
import { handleStart, handleMainMenu, handleCancel } from './handlers/start';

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

  return bot;
}
