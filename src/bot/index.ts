import { registerGroupReports } from './group-reports';
import { registerReadingChat } from './reading-chat';
// Bot instance creation, middleware registration, fallback, and global error handling.
import { Bot, session, type BotConfig } from 'grammy';
import type { DbClient } from '../core/db';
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
import {
  createDbSessionStorage,
  initialSession,
  type BotContext,
} from './session';

export interface CreateBotOptions {
  botInfo?: BotConfig<BotContext>['botInfo'];
  miniAppUrl?: string;
}

export function createBot(
  token: string,
  db: DbClient,
  options?: CreateBotOptions
): Bot<BotContext> {
  const bot = new Bot<BotContext>(
    token,
    options?.botInfo ? { botInfo: options.botInfo } : undefined
  );
  let miniAppUrl: string | undefined;
  if (options?.miniAppUrl) {
    try {
      const url = new URL(options.miniAppUrl);
      if (url.protocol === 'https:' && !url.username && !url.password) miniAppUrl = url.href;
    } catch {
      // A malformed launch URL leaves the standard chat menu available.
    }
  }

  // Persistent D1/SQLite session middleware (stateless-safe for Cloudflare Workers)
  bot.use(
    session({
      initial: initialSession,
      storage: createDbSessionStorage(db),
    })
  );

  if (miniAppUrl) {
    registerGroupReports(bot,db);
    registerReadingChat(bot, db, miniAppUrl);
  } else {
    // Global /start command
    bot.command('start', (ctx) => handleStart(ctx, db, miniAppUrl));

    // Menu navigation callbacks
    bot.callbackQuery('menu_main', handleMainMenu);
    bot.callbackQuery('flow_cancel', handleCancel);

    // Stage 3: challenge creation, viewing, invite links
    registerChallengeHandlers(bot, db);

    // Stage 4: browse challenges, join flow, owner approval
    registerJoinHandlers(bot, db);

    // Stage 5: log reading and view members' reading
    registerLogHandlers(bot, db);

    // Stage 6: view penalty balances
    registerBalanceHandlers(bot, db);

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
  }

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
        reply_markup: mainMenuKeyboard(miniAppUrl),
      });
    } catch {
      // Ignore if unable to message user (e.g. bot blocked)
    }
  });

  return bot;
}
