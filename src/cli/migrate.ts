#!/usr/bin/env bun
import { connectDb, runMigrations } from '../db/client.ts';

const sql = connectDb();
if (!sql) {
  console.error('DATABASE_URL is not set.');
  process.exit(1);
}

try {
  const ran = await runMigrations(sql);
  console.log(
    ran.length > 0
      ? `Applied ${ran.length} migration(s): ${ran.join(', ')}`
      : 'Neon Postgres schema is already up to date.'
  );
} finally {
  await sql.close();
}
