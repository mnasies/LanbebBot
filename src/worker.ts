import { deliverGroupReports } from './bot/group-reports';
import { deliverReadingReminders } from './bot/reading-reminders';
// Cloudflare Worker webhook entrypoint for Lanbeb Bot (uses D1 + grammY cloudflare-mod).
import { Api, BotError, webhookCallback, type BotConfig } from 'grammy';
import { createBot } from './bot/index';
import type { BotContext } from './bot/session';
import { createD1Db, type D1DatabaseLike } from './core/db';
import { handleMiniAppRequest, isMiniAppPath, type MiniAppOptions } from './http/mini-app';
import { finalizeDueReadingDays } from './core/services/reading-days';

export interface Env {
  DB: D1DatabaseLike;
  BOT_TOKEN: string;
  WEBHOOK_SECRET?: string;
  BOT_INFO?: string;
  MINI_APP_ENABLED?: string;
  MINI_APP_URL?: string;
  MINI_APP_SESSION_SECRET?: string;
  MINI_APP_FINALIZED_DAYS?: string;
  ASSETS?: MiniAppOptions['assets'];
}

function parseBotInfo(raw?: string): BotConfig<BotContext>['botInfo'] | undefined {
  if (!raw?.trim()) return undefined;
  try {
    return JSON.parse(raw) as BotConfig<BotContext>['botInfo'];
  } catch {
    return undefined;
  }
}

export default {
  async scheduled(controller: { scheduledTime: number }, env: Env): Promise<void> {
    const db = createD1Db(env.DB);
    const now = new Date(controller.scheduledTime);
    await Promise.all([
      env.MINI_APP_ENABLED === "true" && env.MINI_APP_URL && env.BOT_TOKEN
        ? deliverGroupReports(db,new Api(env.BOT_TOKEN),now) : undefined,
      env.MINI_APP_ENABLED === 'true' && env.MINI_APP_URL && env.BOT_TOKEN
        ? deliverReadingReminders(db, new Api(env.BOT_TOKEN), env.MINI_APP_URL, now) : undefined,
      env.MINI_APP_FINALIZED_DAYS === 'true' ? finalizeDueReadingDays(db, now) : undefined,
    ]);
  },

  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const miniAppEnabled = env.MINI_APP_ENABLED === 'true';

    if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/health')) {
      return new Response('Lanbeb Bot Worker OK', { status: 200 });
    }

    if (isMiniAppPath(url.pathname)) {
      const token = miniAppEnabled ? env.BOT_TOKEN?.trim() : undefined;
      return handleMiniAppRequest(request, {
        db: createD1Db(env.DB),
        botToken: token,
        sessionSecret: env.MINI_APP_SESSION_SECRET,
        assets: miniAppEnabled ? env.ASSETS : undefined,
        telegram: token ? new Api(token) : undefined,
        miniAppUrl: env.MINI_APP_URL,
        botUsername: parseBotInfo(env.BOT_INFO)?.username,
        finalizedDays: env.MINI_APP_FINALIZED_DAYS === 'true',
      });
    }

    // Existing webhook registrations continue using their configured path.
    if (request.method !== 'POST') {
      return new Response('Method Not Allowed', { status: 405 });
    }

    const token = env.BOT_TOKEN?.trim();
    if (!token) {
      console.error('[Lanbeb Worker] BOT_TOKEN secret is not configured.');
      return new Response('Server misconfigured', { status: 500 });
    }

    const db = createD1Db(env.DB);
    const bot = createBot(token, db, {
      botInfo: parseBotInfo(env.BOT_INFO),
      miniAppUrl: miniAppEnabled && env.ASSETS && env.MINI_APP_SESSION_SECRET?.trim() ? env.MINI_APP_URL : undefined,
    });

    const handleWebhook = webhookCallback(bot, 'cloudflare-mod', {
      secretToken: env.WEBHOOK_SECRET?.trim() || undefined,
      onTimeout: 'return',
    });

    try {
      return await handleWebhook(request);
    } catch (err) {
      if (err instanceof BotError) {
        await bot.errorHandler(err);
        return new Response('OK', { status: 200 });
      }
      console.error('[Lanbeb Worker] Unhandled fetch error:', err);
      return new Response('Internal Server Error', { status: 500 });
    }
  },
};
