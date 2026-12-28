/**
 * Applies migrations/*.sql to your own Postgres: `npm run db:setup`. Needs DATABASE_URL (or PGHOST…) in
 * .env.local. Not needed on Amplify, which applies them itself on every deployment.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { getPool } from '../lib/db';

async function main() {
  const db = await getPool();
  if (!db) throw new Error('DATABASE_URL (or PGHOST, PGUSER, …) missing: put it in .env.local.');
  const client = await db.connect();
  // Amplify logins find the `extensions` schema by themselves; other databases need telling.
  await client.query('set search_path = public, extensions');
  await client.query('create schema if not exists app');
  await client.query('create table if not exists app.applied_migrations (name text primary key, applied_at timestamptz not null default now())');
  const done = new Set((await client.query('select name from app.applied_migrations')).rows.map((r) => r.name));
  for (const name of readdirSync('migrations').filter((f) => f.endsWith('.sql')).sort()) {
    if (done.has(name)) continue;
    await client.query('begin'); // a failed file leaves nothing behind: the connection closes without committing
    // Installing PostGIS can outlast the short timeout meant for web requests.
    const slow = { text: readFileSync(`migrations/${name}`, 'utf8'), query_timeout: 300_000 };
    await client.query(slow);
    await client.query('insert into app.applied_migrations (name) values ($1)', [name]);
    await client.query('commit');
    console.log(`Applied ${name}`);
  }
  console.log('Database is up to date.');
  client.release();
  await db.end();
}

main().catch((e) => {
  console.error('Database setup failed:', e.message || e.code || e);
  process.exit(1);
});
