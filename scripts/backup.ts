// WAL-safe SQLite database backup script using better-sqlite3 online backup.
import Database from 'better-sqlite3';
import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';

dotenv.config();

async function runBackup(): Promise<void> {
  const sourcePath = process.env['DB_PATH']?.trim() || 'lanbeb.db';
  if (!fs.existsSync(sourcePath)) {
    console.error(`[Backup] Database file not found at: ${sourcePath}`);
    process.exit(1);
  }

  const customOut = process.argv[2]?.trim();
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const targetPath =
    customOut || path.join('backups', `lanbeb-${timestamp}.db`);

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });

  const db = new Database(sourcePath, { readonly: true });
  try {
    await db.backup(targetPath);
    const stats = fs.statSync(targetPath);
    console.log(`[Backup] Created ${targetPath} (${stats.size} bytes)`);
  } finally {
    db.close();
  }
}

runBackup().catch((err) => {
  console.error('[Backup] Failed:', err);
  process.exit(1);
});
