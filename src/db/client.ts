import { SQL, type TransactionSQL } from 'bun';

export type DbClient = SQL;
export type SqlExecutor = SQL | TransactionSQL;

export { runMigrations } from './migrate.ts';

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

export async function withRepoContext<T>(
  sql: DbClient,
  repo: string,
  fn: (tx: TransactionSQL) => Promise<T>
): Promise<T> {
  return sql.begin(async (tx) => {
    await tx`SELECT set_config('app.repo', ${repo}, true)`;
    return fn(tx);
  });
}

export function toVectorLiteral(vec: number[] | Float32Array): string {
  return `[${Array.from(vec)
    .map((v) => Number(v).toFixed(6))
    .join(',')}]`;
}
