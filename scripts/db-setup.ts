/** Creates or updates the tables: `npm run db:setup`. Needs DATABASE_URL (or PGHOST…) in .env.local. */
import { readFileSync } from 'node:fs';
import { getPool } from '../lib/db';

async function main() {
  const db = getPool();
  if (!db) throw new Error('DATABASE_URL (or PGHOST, PGUSER, …) missing: put it in .env.local.');
  await db.query(readFileSync('db/schema.sql', 'utf8'));
  const { rows } = await db.query('select current_database() as db, postgis_lib_version() as postgis');
  console.log(`Schema ready in "${rows[0].db}" (PostGIS ${rows[0].postgis}).`);
  await db.end();
}

main().catch((e) => {
  console.error('Database setup failed:', e.message || e.code || e);
  process.exit(1);
});
