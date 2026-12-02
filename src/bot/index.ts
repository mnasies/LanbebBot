// Bot instance creation, middleware registration, fallback, and global error handling.
import { Bot, session } from 'grammy';
import { registerBalanceHandlers } from './handlers/balance';
import { registerChallengeHandlers } from './handlers/challenge';
import { registerJoinHandlers } from './handlers/join';
import { registerLogHandlers } from './handlers/log';
import {
  handleCancel,
  handleMainMenu,
  handleStart,
  safeAnswerCallback,
} from './handlers/start';
import { cancelKeyboard, mainMenuKeyboard } from './keyboards';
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

  // Fallback for unexpected messages or stale callbacks
  bot.on('callback_query:data', async (ctx) => {
    await safeAnswerCallback(ctx, 'This action is no longer available.');
  });

  bot.on('message', async (ctx) => {
    if (ctx.session.flow) {
      await ctx.reply(
        'Please send a valid text value for the current step, use the buttons above, or tap Cancel.',
        { reply_markup: cancelKeyboard() }
      );
      return;
    }

    await ctx.reply('Use the menu below or send /start to begin:', {
      reply_markup: mainMenuKeyboard(),
    });
  });

  // Global error handler — keeps bot running and notifies user cleanly
  bot.catch(async (err) => {
    const ctx = err.ctx;
    console.error(
      `[Lanbeb] Error handling update ${ctx.update.update_id}:`,
      err.error
    );

    await safeAnswerCallback(ctx, 'Something went wrong.');
    try {
      await ctx.reply('⚠️ Something went wrong. Please try again or send /start.', {
        reply_markup: mainMenuKeyboard(),
      });
    } catch {
      // Ignore if unable to message user (e.g. bot blocked)
    }
  });

  return bot;
}
