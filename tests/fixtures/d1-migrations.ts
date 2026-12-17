import { readFile, readdir } from 'node:fs/promises';
import type { DbClient } from '../../src/core/db';

export async function applyD1Migrations(db: DbClient) {
  const dir = new URL('../../migrations/', import.meta.url);
  const files = (await readdir(dir)).filter((file) => file.endsWith('.sql')).sort();
  for (const file of files) {
    const sql = await readFile(new URL(file, dir), 'utf8');
    const triggers: string[] = [];
    const ddl = sql.replace(/^--.*$/gm, '').replace(/^CREATE TRIGGER[\s\S]*?^END;/gm, (trigger) => {
      triggers.push(trigger);
      return `trigger_${triggers.length - 1};`;
    });
    const statements = ddl.split(';').map((part) => part.trim()).filter(Boolean)
      .map((part) => part.startsWith('trigger_') ? triggers[Number(part.slice(8))]! : part);
    await db.batch(statements.map((statement) => ({ sql: statement })));
  }
}
