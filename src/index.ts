// Entry point: loads config, initializes DB, starts the bot.
import { loadConfig } from './config';
import { getDb, closeDb } from './core/db';
import { createBot } from './bot/index';

async function main(): Promise<void> {
  const cfg = loadConfig();
  console.log(`[Lanbeb] Loading database at ${cfg.dbPath}...`);
  getDb(cfg.dbPath);
  console.log('[Lanbeb] Database initialized successfully.');

  console.log('[Lanbeb] Creating bot instance...');
  const bot = createBot(cfg.botToken);

  // Graceful shutdown
  const shutdown = async (signal: string) => {
    console.log(`\n[Lanbeb] Received ${signal}. Shutting down gracefully...`);
    try {
      await bot.stop();
    } catch {
      // ignore if not running
    }
    closeDb();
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
