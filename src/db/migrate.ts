import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DbClient } from './client.ts';

function sha256(content: string): string {
  return new Bun.CryptoHasher('sha256').update(content).digest('hex');
}

export async function runMigrations(sql: DbClient): Promise<string[]> {
  await sql`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  const appliedRows = (await sql`
    SELECT version, checksum FROM schema_migrations
  `) as Array<{ checksum: string; version: string }>;
  const applied = new Map(appliedRows.map((r) => [r.version, r.checksum]));

  const sqlDir = join(import.meta.dir, '..', '..', 'sql');
  const files = readdirSync(sqlDir)
    .filter((f) => /^\d+_.*\.sql$/.test(f))
    .sort();

  const ran: string[] = [];
  for (const file of files) {
    const ddl = readFileSync(join(sqlDir, file), 'utf8');
    const sum = sha256(ddl);
    const prev = applied.get(file);
    if (prev) {
      if (prev !== sum) {
        throw new Error(`Migration checksum mismatch for ${file}`);
      }
      continue;
    }

    await sql.begin(async (tx) => {
      await tx.unsafe(ddl);
      await tx`
        INSERT INTO schema_migrations (version, checksum)
        VALUES (${file}, ${sum})
      `;
    });
    ran.push(file);
  }
  return ran;
}
