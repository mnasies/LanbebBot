import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { Transformer } from 'grammy';
import type { Chat, Message, User as TelegramUser } from 'grammy/types';
import { createBot } from '../../src/bot/index';
import { createD1Db, type D1DatabaseLike, type DbClient } from '../../src/core/db';
import { createSqliteDb } from '../../src/core/db-sqlite';
import { createOrUpdate } from '../../src/core/models/user';
import type { User } from '../../src/core/types';
import { issueMiniAppSession } from '../../src/http/mini-app-auth';
import { handleMiniAppRequest } from '../../src/http/mini-app';
import { botInfo } from './telegram';

export function testReadingDatabases(name: string, exercise: (t: TestContext, db: DbClient) => Promise<void>) {
  test(`${name} on SQLite`, async (t) => {
    const sqlite = createSqliteDb(':memory:');
    t.after(sqlite.close);
    await exercise(t, sqlite.client);
  });
  test(`${name} on local D1`, { skip: process.env['LANBEB_TEST_D1'] !== '1' }, async (t) => {
    const { getPlatformProxy } = await import('wrangler');
    const directory = await mkdtemp(join(tmpdir(), 'lanbeb-phase5-d1-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const configPath = join(directory, 'wrangler.json');
    await writeFile(configPath, JSON.stringify({
      name: 'lanbeb-phase5', compatibility_date: '2025-12-01',
      d1_databases: [{ binding: 'DB', database_name: 'lanbeb-phase5', database_id: '00000000-0000-4000-8000-000000000005' }],
    }));
    const harness = await getPlatformProxy<{ DB: D1DatabaseLike }>({ configPath, persist: false, remoteBindings: false });
    t.after(() => harness.dispose());
    const db = createD1Db(harness.env.DB);
    const sql = await readFile(new URL('../../migrations/0001_init.sql', import.meta.url), 'utf8');
    await db.batch(sql.replace(/^--.*$/gm, '').split(';').map((part) => part.trim()).filter(Boolean).map((sql) => ({ sql })));
    await exercise(t, db);
  });
}

export function createReader(db: DbClient, id: number, name: string) {
  return createOrUpdate(db, { telegram_id: id, first_name: name });
}

export async function readingApi(db: DbClient, actor: User | null, path: string, body?: Record<string, unknown>) {
  const secret = 'fixture-only-phase5-key';
  return handleMiniAppRequest(new Request('https://lanbeb.example' + path, {
    method: body === undefined ? 'GET' : 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...(actor ? { Authorization: `Bearer ${await issueMiniAppSession(actor.id, secret)}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  }), { db, botToken: 'fixture-bot', sessionSecret: secret });
}

export function readingChat(db: DbClient, actor: User, miniAppUrl?: string) {
  const bot = createBot('fixture-bot', db, { botInfo, miniAppUrl });
  const from: TelegramUser = { id: actor.telegram_id, is_bot: false, first_name: actor.first_name };
  const chat: Chat.PrivateChat = { id: from.id, first_name: from.first_name, type: 'private' };
  let last: (Message.TextMessage & { chat: Chat.PrivateChat; from: TelegramUser }) | undefined;
  let feedback = '';
  let updateId = 0;
  const transform = async (_previous: unknown, method: string, raw: unknown) => {
    if (method === 'answerCallbackQuery') {
      feedback = (raw as { text?: string }).text ?? '';
      return { ok: true as const, result: true };
    }
    assert.ok(method === 'sendMessage' || method === 'editMessageText', method);
    const payload = raw as Pick<Message.TextMessage, 'text' | 'reply_markup'>;
    last = { ...payload, chat, from: botInfo, message_id: ++updateId, date: 1 };
    return { ok: true as const, result: last };
  };
  bot.api.config.use(transform as Transformer);
  const message = () => {
    assert.ok(last);
    return last;
  };
  return {
    message,
    feedback: () => feedback,
    async say(text: string) {
      await bot.handleUpdate({
        update_id: ++updateId,
        message: { message_id: updateId, date: 1, chat, from, text,
          entities: text === '/start' ? [{ type: 'bot_command', offset: 0, length: 6 }] : undefined },
      });
    },
    async tap(data: string) {
      const current = message();
      assert.ok(current.reply_markup?.inline_keyboard.flat().some(
        (button) => 'callback_data' in button && button.callback_data === data
      ), data);
      await bot.handleUpdate({
        update_id: ++updateId,
        callback_query: { id: String(updateId), from, chat_instance: 'fixture', message: current, data },
      });
    },
  };
}
