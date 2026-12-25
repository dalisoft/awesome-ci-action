#!/usr/bin/env bun
import { connectDb, runMigrations } from '../db/client.ts';

const sql = connectDb();
if (!sql) {
  console.error('DATABASE_URL is not set.');
  process.exit(1);
}

try {
  await runMigrations(sql);
  console.log('Neon Postgres schema migrated (pgvector + pg_trgm + tables).');
} finally {
  await sql.close();
}
