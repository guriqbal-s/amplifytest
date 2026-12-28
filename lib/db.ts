import { Pool, type PoolConfig } from 'pg';
import { RDS_CA } from './rds-ca';

let pool: Pool | null | undefined;

function config(): PoolConfig | null {
  const { DATABASE_URL, PGHOST } = process.env;
  if (!DATABASE_URL && !PGHOST) return null;
  // With only PGHOST set, pg itself reads PGPORT / PGDATABASE / PGUSER / PGPASSWORD.
  const base: PoolConfig = {};
  let host = PGHOST ?? '';
  if (DATABASE_URL) {
    const url = new URL(DATABASE_URL);
    host = url.hostname;
    // An sslmode in the URL would replace the `ssl` settings below.
    url.searchParams.delete('sslmode');
    base.connectionString = url.toString();
  }
  const local = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(host);
  return {
    ...base,
    // Always encrypted and verified, except for a database on this machine.
    ssl: local ? false : { ca: RDS_CA, rejectUnauthorized: true },
    // Each serverless instance has its own pool, so keep it small.
    max: Number(process.env.PG_POOL_MAX) || 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
    query_timeout: 15_000,
  };
}

/**
 * Server-side Postgres pool (Amazon RDS, or any PostGIS host). Returns null when unconfigured,
 * in which case the app runs on OCM + in-memory fallbacks. Used only by lib/store.ts and scripts/.
 */
export function getPool(): Pool | null {
  if (pool !== undefined) return pool;
  const c = config();
  pool = c ? new Pool(c) : null;
  // Without a listener, an idle connection dropped by the server would crash the process.
  pool?.on('error', (e) => console.warn('[db] idle connection error:', e.message));
  return pool;
}
