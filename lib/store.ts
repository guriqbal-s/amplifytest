/**
 * The single database adapter: every SQL statement the app runs lives here.
 * Schema: db/schema.sql. Connection: lib/db.ts.
 * All functions return null / no-op when the database is not configured.
 */
import { getPool } from './db';
import type { Bounds, ReportKind, Station } from './types';

/* eslint-disable @typescript-eslint/no-explicit-any */

export const dbEnabled = () => getPool() !== null;

/** Runs a query; null when the database is not configured. */
async function rows<T = any>(sql: string, params: unknown[] = []): Promise<T[] | null> {
  const db = getPool();
  if (!db) return null;
  return (await db.query(sql, params)).rows as T[];
}

/** Runs a write; false when the database is not configured. */
const run = async (sql: string, params: unknown[]): Promise<boolean> => (await rows(sql, params)) !== null;

export async function dbStationsInBbox(
  b: Bounds,
  ref: { lat: number; lng: number } | null,
  limit = 300,
): Promise<Station[] | null> {
  const res = await rows<{ list: any[] }>('select public.stations_in_bbox($1,$2,$3,$4,$5,$6,$7) as list', [
    b.west, b.south, b.east, b.north, limit, ref?.lat ?? null, ref?.lng ?? null,
  ]);
  if (!res) return null;
  return (res[0]?.list ?? []).map((r) => ({ ...r, verified: false, photos: [], source: 'db' as const }));
}

/** Inserts or updates stations and replaces their connectors, 500 stations per transaction. */
export async function dbUpsertStations(stations: Station[]): Promise<void> {
  const db = getPool();
  if (!db || stations.length === 0) return;
  // One row per id (Postgres rejects duplicates in one upsert), in a fixed order so that
  // two syncs running at once can't deadlock.
  const unique = [...new Map(stations.map((s) => [s.id, s])).values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  const client = await db.connect();
  let broken: Error | undefined;
  try {
    for (let i = 0; i < unique.length; i += 500) {
      const chunk = unique.slice(i, i + 500);
      const stationRows = chunk.map((s) => ({
        id: s.id, name: s.name, operator: s.operator, address: s.address, city: s.city, state: s.state,
        country: s.country, lat: s.lat, lng: s.lng, status: s.status, max_kw: s.maxKw,
        source: s.source === 'db' ? 'seed' : s.source,
      }));
      const connectorRows = chunk.flatMap((s) =>
        s.connectors.map((c) => ({
          station_id: s.id, plug: c.plug, power_kw: c.powerKw, bays: c.bays,
          tariff_inr_per_kwh: c.tariffInrPerKwh, current_type: c.current,
        })),
      );
      await client.query('begin');
      await client.query(
        `insert into public.stations (id, name, operator, address, city, state, country, lat, lng, status, max_kw, source, synced_at)
         select r.*, now() from jsonb_to_recordset($1::jsonb) as r(
           id text, name text, operator text, address text, city text, state text, country text,
           lat double precision, lng double precision, status text, max_kw numeric, source text)
         on conflict (id) do update set
           name = excluded.name, operator = excluded.operator, address = excluded.address, city = excluded.city,
           state = excluded.state, country = excluded.country, lat = excluded.lat, lng = excluded.lng,
           status = excluded.status, max_kw = excluded.max_kw, source = excluded.source, synced_at = excluded.synced_at`,
        [JSON.stringify(stationRows)],
      );
      await client.query('delete from public.connectors where station_id = any($1::text[])', [chunk.map((s) => s.id)]);
      await client.query(
        `insert into public.connectors (station_id, plug, power_kw, bays, tariff_inr_per_kwh, current_type)
         select * from jsonb_to_recordset($1::jsonb) as r(
           station_id text, plug text, power_kw numeric, bays int, tariff_inr_per_kwh numeric, current_type text)`,
        [JSON.stringify(connectorRows)],
      );
      await client.query('commit');
    }
  } catch (e) {
    // If even the rollback fails, the connection is unusable: discard it instead of returning it to the pool.
    await client.query('rollback').catch((err: Error) => (broken = err));
    throw new Error(`upsert stations: ${(e as Error).message}`);
  } finally {
    client.release(broken);
  }
}

export interface DbReport {
  station_id: string;
  kind: ReportKind;
  created_at: string;
}
export interface DbPhoto {
  station_id: string;
  public_id: string;
  created_at: string;
}

/** pg returns timestamps as Date objects; the app works with ISO strings. */
const isoCreated = <T extends { created_at: Date }>(r: T) => ({ ...r, created_at: r.created_at.toISOString() });

export async function dbReportsAndPhotos(
  ids: string[],
  sinceIso: string,
): Promise<{ reports: DbReport[]; photos: DbPhoto[] } | null> {
  if (!dbEnabled()) return null;
  if (ids.length === 0) return { reports: [], photos: [] };
  const [reports, photos] = await Promise.all([
    rows<{ station_id: string; kind: ReportKind; created_at: Date }>(
      'select station_id, kind, created_at from public.station_reports where station_id = any($1::text[]) and created_at >= $2',
      [ids, sinceIso],
    ),
    rows<{ station_id: string; public_id: string; created_at: Date }>(
      'select station_id, public_id, created_at from public.station_photos where station_id = any($1::text[]) order by created_at desc',
      [ids],
    ),
  ]);
  return { reports: (reports ?? []).map(isoCreated), photos: (photos ?? []).map(isoCreated) };
}

/** Who is reporting: a signed-in user (rate-limited per account) or an anonymous IP hash. */
export type Reporter = { ipHash: string; userId?: string | null };

export async function dbRecentReportExists(stationId: string, who: Reporter, sinceIso: string): Promise<boolean | null> {
  const res = await rows<{ hit: boolean }>(
    `select exists (select 1 from public.station_reports
       where station_id = $1 and created_at >= $2 and ${who.userId ? 'user_id = $3::uuid' : 'ip_hash = $3'}) as hit`,
    [stationId, sinceIso, who.userId || who.ipHash],
  );
  return res && res[0].hit;
}

export const dbInsertReport = (stationId: string, kind: ReportKind, who: Reporter): Promise<boolean> =>
  run('insert into public.station_reports (station_id, kind, ip_hash, user_id) values ($1, $2, $3, $4)', [
    stationId, kind, who.ipHash, who.userId ?? null,
  ]);

export const dbInsertPhoto = (stationId: string, publicId: string, userId?: string | null): Promise<boolean> =>
  run('insert into public.station_photos (station_id, public_id, user_id) values ($1, $2, $3)', [stationId, publicId, userId ?? null]);

/* ───────────────────────────── accounts ───────────────────────────── */

export interface DbProfile {
  email: string;
  name: string;
  alerts: boolean;
}

/**
 * Creates the profile row for a Cognito user if needed and returns it. The email always follows
 * Cognito; the display name is only taken from Cognito the first time, then owned by this table.
 */
export async function dbEnsureUser(u: { id: string; email: string; name: string }): Promise<DbProfile | null> {
  const res = await rows<DbProfile>(
    `insert into public.users (id, email, display_name) values ($1, $2, $3)
     on conflict (id) do update set email = excluded.email
     returning email, display_name as name, email_alerts as alerts`,
    [u.id, u.email, u.name],
  );
  return res && res[0];
}

export const dbUpdateUser = (userId: string, patch: { name?: string; alerts?: boolean }): Promise<boolean> =>
  run(
    `update public.users set display_name = coalesce($2, display_name), email_alerts = coalesce($3, email_alerts) where id = $1`,
    [userId, patch.name ?? null, patch.alerts ?? null],
  );

export interface DbBookmark {
  id: string;
  name: string;
  lat: number;
  lng: number;
  maxKw: number;
}

export const dbListBookmarks = (userId: string): Promise<DbBookmark[] | null> =>
  rows<DbBookmark>(
    `select station_id as id, name, lat, lng, max_kw::float8 as "maxKw" from public.bookmarks
     where user_id = $1 order by created_at desc limit 200`,
    [userId],
  );

export async function dbUpsertBookmarks(userId: string, items: DbBookmark[]): Promise<boolean> {
  if (!dbEnabled()) return false;
  const unique = [...new Map(items.map((b) => [b.id, b])).values()];
  if (unique.length === 0) return true;
  return run(
    `insert into public.bookmarks (user_id, station_id, name, lat, lng, max_kw)
     select $1, r.id, r.name, r.lat, r.lng, r."maxKw"
     from jsonb_to_recordset($2::jsonb) as r(id text, name text, lat double precision, lng double precision, "maxKw" numeric)
     on conflict (user_id, station_id) do update set
       name = excluded.name, lat = excluded.lat, lng = excluded.lng, max_kw = excluded.max_kw`,
    [userId, JSON.stringify(unique)],
  );
}

export const dbDeleteBookmark = (userId: string, stationId: string): Promise<boolean> =>
  run('delete from public.bookmarks where user_id = $1 and station_id = $2', [userId, stationId]);

/* ───────────────────────────── alerts ───────────────────────────── */

/** Users who bookmarked a station (and the name they saved it under). */
export const dbBookmarkersOf = (stationId: string): Promise<{ userId: string; name: string }[] | null> =>
  rows('select user_id as "userId", name from public.bookmarks where station_id = $1 limit 500', [stationId]);

/** Where to email a user, and whether they want alerts. */
export async function dbUserContact(userId: string): Promise<DbProfile | null> {
  const res = await rows<DbProfile>('select email, display_name as name, email_alerts as alerts from public.users where id = $1', [userId]);
  return res?.[0] ?? null;
}

/**
 * Atomically claims the right to send one alert: returns true (and records it) only if this
 * user hasn't had this alert for this station since `sinceIso`. Prevents duplicate emails.
 */
export async function dbClaimAlert(userId: string, stationId: string, kind: string, sinceIso: string): Promise<boolean> {
  const res = await rows<{ ok: boolean }>('select public.claim_alert($1, $2, $3, $4) as ok', [userId, stationId, kind, sinceIso]);
  return res?.[0]?.ok === true;
}

/** Counts of a user's contributions, for the account page. */
export async function dbUserStats(userId: string): Promise<{ reports: number; photos: number; bookmarks: number } | null> {
  const res = await rows<{ reports: number; photos: number; bookmarks: number }>(
    `select (select count(*)::int from public.station_reports where user_id = $1) as reports,
            (select count(*)::int from public.station_photos  where user_id = $1) as photos,
            (select count(*)::int from public.bookmarks       where user_id = $1) as bookmarks`,
    [userId],
  );
  return res && res[0];
}

/* ───────────────────────────── Google usage ───────────────────────────── */

export async function dbIncrementUsage(sku: string, month: string): Promise<number | null> {
  const res = await rows<{ n: string }>('select public.increment_usage($1, $2) as n', [sku, month]);
  return res && Number(res[0].n);
}

export async function dbReadUsage(month: string): Promise<Record<string, number> | null> {
  const res = await rows<{ sku: string; count: string }>('select sku, count from public.api_usage where month = $1', [month]);
  return res && Object.fromEntries(res.map((r) => [r.sku, Number(r.count)]));
}
