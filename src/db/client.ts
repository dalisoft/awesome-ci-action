import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SQL } from 'bun';

export type DbClient = SQL;

export function connectDb(): DbClient | null {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  const isLocal = url.includes('localhost') || url.includes('127.0.0.1');
  return new SQL({
    connectionTimeout: 15,
    idleTimeout: 20,
    max: 5,
    tls: !isLocal,
    url
  });
}

export async function runMigrations(sql: DbClient): Promise<void> {
  const schemaPath = join(import.meta.dir, '..', '..', 'sql', '001_init.sql');
  await sql.unsafe(readFileSync(schemaPath, 'utf8'));
}

export function toVectorLiteral(vec: number[] | Float32Array): string {
  return `[${Array.from(vec)
    .map((v) => Number(v).toFixed(6))
    .join(',')}]`;
}
