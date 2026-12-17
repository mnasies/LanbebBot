import { readFile, readdir } from 'node:fs/promises';
import type { DbClient } from '../../src/core/db';

export async function applyD1Migrations(db: DbClient) {
  const dir = new URL('../../migrations/', import.meta.url);
  const files = (await readdir(dir)).filter((file) => file.endsWith('.sql')).sort();
  for (const file of files) {
    const sql = await readFile(new URL(file, dir), 'utf8');
    const statements = sql.replace(/^--.*$/gm, '').split(';').map((part) => part.trim()).filter(Boolean);
    await db.batch(statements.map((statement) => ({ sql: statement })));
  }
}
