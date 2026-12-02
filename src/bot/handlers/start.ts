// Handler: /start command, user registration, main menu.
import type { BotContext } from '../session';
import { createOrUpdate } from '../../core/models/user';
import { mainMenuKeyboard } from '../keyboards';
import { welcomeText, mainMenuText } from '../format';

export async function handleStart(ctx: BotContext): Promise<void> {
  const from = ctx.from;
  if (!from) return;

  // Register or update user in database
  createOrUpdate({
    telegram_id: from.id,
    first_name: from.first_name,
    last_name: from.last_name || null,
    username: from.username || null,
  });

  // Reset any active flow
  ctx.session.flow = null;
  ctx.session.step = null;
  ctx.session.draft = {};

  const startPayload = ctx.match as string | undefined;
  if (startPayload && typeof startPayload === 'string' && startPayload.trim().startsWith('invite_')) {
    // Forward to invite flow via session or trigger
    ctx.session.flow = 'join_invite';
    ctx.session.step = 'view';
    ctx.session.draft = { inviteToken: startPayload.trim().replace(/^invite_/, '') };
    // Let the join handler or next router process it if registered, or emit event
    // We will call the join handler check in router
    return;
  }

  await ctx.reply(welcomeText(from.first_name), {
    parse_mode: 'Markdown',
    reply_markup: mainMenuKeyboard(),
  });
}

export async function handleMainMenu(ctx: BotContext): Promise<void> {
  ctx.session.flow = null;
  ctx.session.step = null;
  ctx.session.draft = {};

  if (ctx.callbackQuery) {
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(mainMenuText(), {
      parse_mode: 'Markdown',
      reply_markup: mainMenuKeyboard(),
    });
  } else {
    await ctx.reply(mainMenuText(), {
      parse_mode: 'Markdown',
      reply_markup: mainMenuKeyboard(),
    });
  }
}

export async function handleCancel(ctx: BotContext): Promise<void> {
  ctx.session.flow = null;
  ctx.session.step = null;
  ctx.session.draft = {};

  if (ctx.callbackQuery) {
    await ctx.answerCallbackQuery('Cancelled');
    await ctx.editMessageText('Action cancelled.\n\n' + mainMenuText(), {
      parse_mode: 'Markdown',
      reply_markup: mainMenuKeyboard(),
    });
  } else {
    await ctx.reply('Action cancelled.\n\n' + mainMenuText(), {
      parse_mode: 'Markdown',
      reply_markup: mainMenuKeyboard(),
    });
  }
}
