// Handler: /start command, user registration, main menu, shared handler helpers.
import type { DbClient } from '../../core/db';
import { createOrUpdate, findByTelegramId } from '../../core/models/user';
import type { User } from '../../core/types';
import { mainMenuText, welcomeText } from '../format';
import { mainMenuKeyboard } from '../keyboards';
import { resetSession, type BotContext } from '../session';
import { handleInviteStart } from './challenge';

export async function ensureUser(
  ctx: BotContext,
  db: DbClient
): Promise<User | null> {
  if (!ctx.from) return null;
  const existing = await findByTelegramId(db, ctx.from.id);
  if (existing) return existing;

  return createOrUpdate(db, {
    telegram_id: ctx.from.id,
    first_name: ctx.from.first_name,
    last_name: ctx.from.last_name ?? null,
    username: ctx.from.username ?? null,
  });
}

export function sanitizeText(text: string): string {
  return text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
}

export function parseIntInRange(text: string, min: number, max: number): number | null {
  const cleaned = text.trim();
  if (!/^\d+$/.test(cleaned)) return null;
  const val = Number(cleaned);
  return Number.isSafeInteger(val) && val >= min && val <= max ? val : null;
}

export function parsePositiveInt(text: string, max = 1_000_000): number | null {
  return parseIntInRange(text, 1, max);
}

export function parseNonNegativeInt(text: string, max = 1_000_000): number | null {
  return parseIntInRange(text, 0, max);
}

export async function safeAnswerCallback(
  ctx: BotContext,
  text?: string
): Promise<void> {
  if (!ctx.callbackQuery) return;
  try {
    await ctx.answerCallbackQuery(text);
  } catch {
    // Ignore expired or already-answered callback query errors
  }
}

export async function safeEditMessageText(
  ctx: BotContext,
  text: string,
  extra?: Parameters<BotContext['editMessageText']>[1]
): Promise<void> {
  if (!ctx.callbackQuery) {
    await ctx.reply(text, extra);
    return;
  }

  try {
    await ctx.editMessageText(text, extra);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('message is not modified')) {
      return;
    }
    await ctx.reply(text, extra);
  }
}

export async function handleStart(ctx: BotContext, db: DbClient, miniAppUrl?: string): Promise<void> {
  const from = ctx.from;
  if (!from) return;

  await createOrUpdate(db, {
    telegram_id: from.id,
    first_name: from.first_name,
    last_name: from.last_name || null,
    username: from.username || null,
  });

  resetSession(ctx.session);

  const startPayload = ctx.match as string | undefined;
  if (startPayload && typeof startPayload === 'string' && startPayload.trim().startsWith('invite_')) {
    const token = startPayload.trim().replace(/^invite_/, '');
    ctx.session.flow = 'join_invite';
    ctx.session.step = 'view';
    ctx.session.draft = { inviteToken: token };
    await handleInviteStart(ctx, db, token, ctx.chat?.type === 'private' ? miniAppUrl : undefined);
    return;
  }

  await ctx.reply(welcomeText(from.first_name), {
    parse_mode: 'Markdown',
    reply_markup: mainMenuKeyboard(ctx.chat?.type === 'private' ? miniAppUrl : undefined),
  });
}

export async function handleMainMenu(ctx: BotContext): Promise<void> {
  resetSession(ctx.session);
  await safeAnswerCallback(ctx);
  await safeEditMessageText(ctx, mainMenuText(), {
    parse_mode: 'Markdown',
    reply_markup: mainMenuKeyboard(),
  });
}

export async function handleCancel(ctx: BotContext): Promise<void> {
  resetSession(ctx.session);
  await safeAnswerCallback(ctx, 'Cancelled');
  await safeEditMessageText(ctx, 'Action cancelled.\n\n' + mainMenuText(), {
    parse_mode: 'Markdown',
    reply_markup: mainMenuKeyboard(),
  });
}
