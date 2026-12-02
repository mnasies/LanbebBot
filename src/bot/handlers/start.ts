// Handler: /start command, user registration, main menu, shared handler helpers.
import { createOrUpdate, findByTelegramId } from '../../core/models/user';
import type { User } from '../../core/types';
import { mainMenuText, welcomeText } from '../format';
import { mainMenuKeyboard } from '../keyboards';
import { resetSession, type BotContext } from '../session';
import { handleInviteStart } from './challenge';

export function ensureUser(ctx: BotContext): User | null {
  if (!ctx.from) return null;
  return (
    findByTelegramId(ctx.from.id) ??
    createOrUpdate({
      telegram_id: ctx.from.id,
      first_name: ctx.from.first_name,
      last_name: ctx.from.last_name ?? null,
      username: ctx.from.username ?? null,
    })
  );
}

export function parsePositiveInt(text: string): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const val = Number(text.trim());
  return Number.isSafeInteger(val) && val > 0 ? val : null;
}

export function parseNonNegativeInt(text: string): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const val = Number(text.trim());
  return Number.isSafeInteger(val) && val >= 0 ? val : null;
}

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
  resetSession(ctx.session);

  const startPayload = ctx.match as string | undefined;
  if (startPayload && typeof startPayload === 'string' && startPayload.trim().startsWith('invite_')) {
    const token = startPayload.trim().replace(/^invite_/, '');
    ctx.session.flow = 'join_invite';
    ctx.session.step = 'view';
    ctx.session.draft = { inviteToken: token };
    await handleInviteStart(ctx, token);
    return;
  }

  await ctx.reply(welcomeText(from.first_name), {
    parse_mode: 'Markdown',
    reply_markup: mainMenuKeyboard(),
  });
}

export async function handleMainMenu(ctx: BotContext): Promise<void> {
  resetSession(ctx.session);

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
  resetSession(ctx.session);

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
