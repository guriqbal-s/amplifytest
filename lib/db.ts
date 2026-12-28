import { rootCertificates } from 'node:tls';
import { createDatabaseConnector } from '@aws-amplifygen3/db-js';
import { Pool, type PoolConfig } from 'pg';
import { RDS_CA } from './rds-ca';

const { DATABASE_URL, PGHOST, AMPLIFY_DATABASE_HOST } = process.env;

/**
 * Where the data lives, first match wins:
 *  1. DATABASE_URL or PGHOST…: any Postgres + PostGIS (Docker, Amazon RDS, local).
 *  2. AMPLIFY_DATABASE_HOST: the Amplify backend's own database. Amplify sets it in deployments.
 * With neither, the app runs on OCM + in-memory fallbacks.
 */
export const dbConfigured = Boolean(DATABASE_URL || PGHOST || AMPLIFY_DATABASE_HOST);

function ownDatabase(): PoolConfig {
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
  // Always encrypted and verified, except for a database on this machine.
  return { ...base, ssl: local ? false : { ca: [...rootCertificates, RDS_CA], rejectUnauthorized: true } };
}

async function connect(): Promise<Pool> {
  // The connector signs in with the deployment's IAM role: short-lived tokens, verified TLS, no password.
  const source = DATABASE_URL || PGHOST ? ownDatabase() : await createDatabaseConnector().pgConfig();
  const pool = new Pool({
    ...source,
    // Each serverless instance has its own pool, so keep it small.
    max: Number(process.env.PG_POOL_MAX) || 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 15_000, // Amplify's database sleeps when idle and needs a moment to wake
    query_timeout: 15_000,
  });
  // Without a listener, an idle connection dropped by the server would crash the process.
  pool.on('error', (e) => console.warn('[db] idle connection error:', e.message));
  return pool;
}

let pool: Promise<Pool> | undefined;

/** Server-side Postgres pool, or null when unconfigured. Used only by lib/store.ts and scripts/. */
export async function getPool(): Promise<Pool | null> {
  if (!dbConfigured) return null;
  pool ??= connect().catch((e) => {
    pool = undefined; // try again on the next request
    throw e;
  });
  return pool;
}
