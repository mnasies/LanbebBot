import { deliverGroupReports } from './bot/group-reports';
import { deliverReadingReminders } from './bot/reading-reminders';
// Local Node.js entry point: loads config, initializes SQLite DB, starts long-polling.
import { createBot } from './bot/index';
import { loadConfig } from './config';
import { createSqliteDb } from './core/db-sqlite';

async function main(): Promise<void> {
  const cfg = loadConfig();
  console.log(`[Lanbeb] Loading SQLite database at ${cfg.dbPath}...`);
  const sqlite = createSqliteDb(cfg.dbPath);
  console.log('[Lanbeb] Database initialized successfully.');

  console.log('[Lanbeb] Creating bot instance...');
  const bot = createBot(cfg.botToken, sqlite.client, { miniAppUrl: cfg.miniAppUrl });

  let delivering = false;
  async function remind() {
    if (delivering || !cfg.miniAppUrl) return;
    delivering = true;
    try { await Promise.all([deliverReadingReminders(sqlite.client, bot.api, cfg.miniAppUrl), deliverGroupReports(sqlite.client,bot.api)]); }
    catch { console.error('[Lanbeb] Scheduled reminder check failed.'); }
    finally { delivering = false; }
  }
  const timer = setInterval(() => void remind(), 60000);
  void remind();

  // Graceful shutdown
  const shutdown = async (signal: string) => {
    console.log(`\n[Lanbeb] Received ${signal}. Shutting down gracefully...`);
    clearInterval(timer);
    try {
      await bot.stop();
    } catch {
      // ignore if not running
    }
    sqlite.close();
    console.log('[Lanbeb] Database closed. Goodbye!');
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  console.log('[Lanbeb] Starting bot long-polling...');
  await bot.start({
    onStart(botInfo) {
      console.log(`[Lanbeb] Bot started successfully as @${botInfo.username} (ID: ${botInfo.id})`);
    },
  });
}

main().catch((err) => {
  console.error('[Lanbeb] Fatal error on startup:', err);
  process.exit(1);
});
