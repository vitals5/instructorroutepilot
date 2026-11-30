import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool, types } = pg;

// Return PostgreSQL DATE columns (OID 1082) as literal YYYY-MM-DD strings without local TZ shifts
types.setTypeParser(1082, (val: string) => val);

const MIGRATION_LOCK_KEY = 71048291;

let poolInstance: pg.Pool | null = null;

function buildDatabaseUrlFromEnv(): string {
  if (process.env.DATABASE_URL?.trim()) {
    return process.env.DATABASE_URL.trim();
  }
  const host = process.env.POSTGRES_HOST?.trim() || 'db';
  const port = process.env.POSTGRES_PORT?.trim() || '5432';
  const user = encodeURIComponent(process.env.POSTGRES_USER?.trim() || 'postgres');
  const password = encodeURIComponent(process.env.POSTGRES_PASSWORD?.trim() || '');
  const dbName = encodeURIComponent(process.env.POSTGRES_DB?.trim() || 'instructorroutepilot');
  return `postgresql://${user}:${password}@${host}:${port}/${dbName}`;
}

export function getPool(): pg.Pool {
  if (!poolInstance) {
    poolInstance = new Pool({
      connectionString: buildDatabaseUrlFromEnv(),
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
  }
  return poolInstance;
}

export async function closePool(): Promise<void> {
  if (poolInstance) {
    await poolInstance.end();
    poolInstance = null;
  }
}

export async function withTransaction<T>(
  fn: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Applies pending `.sql` migrations inside `server/migrations/` using a PostgreSQL advisory lock.
 */
export async function runMigrations(): Promise<string[]> {
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const migrationsDir = resolve(currentDir, '../migrations');
  const files = readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  const client = await getPool().connect();
  const appliedNow: string[] = [];

  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const existingRes = await client.query<{ version: string }>(
      'SELECT version FROM schema_migrations',
    );
    const appliedSet = new Set(existingRes.rows.map((r) => r.version));

    for (const file of files) {
      if (appliedSet.has(file)) {
        continue;
      }
      const sql = readFileSync(resolve(migrationsDir, file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          'INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING',
          [file],
        );
        await client.query('COMMIT');
        appliedNow.push(file);
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw err;
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]).catch(() => undefined);
    client.release();
  }

  return appliedNow;
}

export async function checkDatabaseHealth(): Promise<boolean> {
  try {
    await getPool().query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}
