// Cloudflare Worker webhook entrypoint for Lanbeb Bot (uses D1 + grammY cloudflare-mod).
import { BotError, webhookCallback, type BotConfig } from 'grammy';
import { createBot } from './bot/index';
import type { BotContext } from './bot/session';
import { createD1Db, type D1DatabaseLike } from './core/db';

export interface Env {
  DB: D1DatabaseLike;
  BOT_TOKEN: string;
  WEBHOOK_SECRET?: string;
  BOT_INFO?: string;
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
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/health')) {
      return new Response('Lanbeb Bot Worker OK', { status: 200 });
    }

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
