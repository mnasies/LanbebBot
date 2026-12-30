import { InlineKeyboard, type Api } from 'grammy';
import type { DbClient } from '../core/db';
import { findById } from '../core/models/user';
import type { JoinRequestResult, ReviewJoinResult } from '../core/services/commitment';
import type { User } from '../core/types';
import { escapeMarkdown, formatOwnerJoinNotification } from './format';
import { backToMenuKeyboard, ownerReviewKeyboard } from './keyboards';

export type TelegramJoinApi = Pick<Api, 'sendMessage' | 'getMe'>;

export async function notifyJoinRequest(
  api: TelegramJoinApi,
  db: DbClient,
  applicant: User,
  request: Extract<JoinRequestResult, { ok: true }>, miniAppUrl?: string
): Promise<void> {
  try {
    const owner = await findById(db, request.challenge.owner_id);
    if (!owner || owner.telegram_id === applicant.telegram_id) return;
    const username = miniAppUrl ? (await api.getMe().catch(()=>undefined))?.username : undefined;
    const profile = username ? `https://t.me/${username}?startapp=profile_${applicant.id}` : undefined;
    const keyboard = miniAppUrl ? new InlineKeyboard().webApp('Open Lanbeb', miniAppUrl) : ownerReviewKeyboard(request.membership.id);
    if (profile) keyboard.row().url('Reader profile',profile);
    await api.sendMessage(
      owner.telegram_id,
      formatOwnerJoinNotification(request.challenge.name, applicant, request.commitments,profile),
      { parse_mode: 'Markdown', reply_markup: keyboard }
    );
  } catch {
    console.error('[Lanbeb] Failed to notify challenge owner.');
  }
}

export async function notifyJoinDecision(
  api: Pick<TelegramJoinApi, 'sendMessage'>,
  result: ReviewJoinResult, miniAppUrl?: string
): Promise<void> {
  if (!result.applicant) return;
  const name = escapeMarkdown(result.challenge.name);
  const text = result.membership.status === 'approved'
    ? `🎉 *Approved!* You are now a member of *${name}*.\n\nUse *Log Reading* from the main menu to track your daily pages!`
    : `❌ Your request to join *${name}* was declined by the owner.`;
  try {
    await api.sendMessage(result.applicant.telegram_id, text, {
      parse_mode: 'Markdown', reply_markup: miniAppUrl ? new InlineKeyboard().webApp('Open Lanbeb', miniAppUrl) : backToMenuKeyboard(),
    });
  } catch {
    console.error('[Lanbeb] Failed to notify applicant.');
  }
}
