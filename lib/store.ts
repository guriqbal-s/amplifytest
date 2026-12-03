/**
 * The single database adapter. Everything Postgres/PostGIS-specific lives here,
 * so replacing Supabase with plain `pg` means rewriting only this file.
 * All functions return null / no-op when the database is not configured.
 */
import { getSupabase } from './supabase';
import type { Bounds, Connector, ReportKind, Station } from './types';

/* eslint-disable @typescript-eslint/no-explicit-any */

export const dbEnabled = () => getSupabase() !== null;

export async function dbStationsInBbox(
  b: Bounds,
  ref: { lat: number; lng: number } | null,
  limit = 300,
): Promise<Station[] | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.rpc('stations_in_bbox', {
    west: b.west,
    south: b.south,
    east: b.east,
    north: b.north,
    max_rows: limit,
    ref_lat: ref?.lat ?? null,
    ref_lng: ref?.lng ?? null,
  });
  if (error) throw new Error(`stations_in_bbox: ${error.message}`);
  return ((data as any[]) ?? []).map((r) => ({
    ...r,
    verified: false,
    photos: [],
    source: 'db' as const,
  }));
}

export async function dbUpsertStations(stations: Station[]): Promise<void> {
  const sb = getSupabase();
  if (!sb || stations.length === 0) return;
  const rows = stations.map((s) => ({
    id: s.id,
    name: s.name,
    operator: s.operator,
    address: s.address,
    city: s.city,
    state: s.state,
    country: s.country,
    lat: s.lat,
    lng: s.lng,
    status: s.status,
    max_kw: s.maxKw,
    source: s.source === 'db' ? 'seed' : s.source,
    synced_at: new Date().toISOString(),
  }));
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await sb.from('stations').upsert(rows.slice(i, i + 500), { onConflict: 'id' });
    if (error) throw new Error(`upsert stations: ${error.message}`);
  }
  const ids = stations.map((s) => s.id);
  for (let i = 0; i < ids.length; i += 200) {
    const { error } = await sb.from('connectors').delete().in('station_id', ids.slice(i, i + 200));
    if (error) throw new Error(`clear connectors: ${error.message}`);
  }
  const conns = stations.flatMap((s) =>
    s.connectors.map((c: Connector) => ({
      station_id: s.id,
      plug: c.plug,
      power_kw: c.powerKw,
      bays: c.bays,
      tariff_inr_per_kwh: c.tariffInrPerKwh,
      current_type: c.current,
    })),
  );
  for (let i = 0; i < conns.length; i += 1000) {
    const { error } = await sb.from('connectors').insert(conns.slice(i, i + 1000));
    if (error) throw new Error(`insert connectors: ${error.message}`);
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

export async function dbReportsAndPhotos(
  ids: string[],
  sinceIso: string,
): Promise<{ reports: DbReport[]; photos: DbPhoto[] } | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const reports: DbReport[] = [];
  const photos: DbPhoto[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const chunk = ids.slice(i, i + 150);
    const [r, p] = await Promise.all([
      sb.from('station_reports').select('station_id,kind,created_at').in('station_id', chunk).gte('created_at', sinceIso),
      sb.from('station_photos').select('station_id,public_id,created_at').in('station_id', chunk).order('created_at', { ascending: false }),
    ]);
    if (r.error) throw new Error(r.error.message);
    if (p.error) throw new Error(p.error.message);
    reports.push(...((r.data as DbReport[]) ?? []));
    photos.push(...((p.data as DbPhoto[]) ?? []));
  }
  return { reports, photos };
}

/** Who is reporting: a signed-in user (rate-limited per account) or an anonymous IP hash. */
export type Reporter = { ipHash: string; userId?: string | null };

export async function dbRecentReportExists(stationId: string, who: Reporter, sinceIso: string): Promise<boolean | null> {
  const sb = getSupabase();
  if (!sb) return null;
  let q = sb
    .from('station_reports')
    .select('id', { count: 'exact', head: true })
    .eq('station_id', stationId)
    .gte('created_at', sinceIso);
  q = who.userId ? q.eq('user_id', who.userId) : q.eq('ip_hash', who.ipHash);
  const { count, error } = await q;
  if (error) throw new Error(error.message);
  return (count ?? 0) > 0;
}

export async function dbInsertReport(stationId: string, kind: ReportKind, who: Reporter): Promise<boolean> {
  const sb = getSupabase();
  if (!sb) return false;
  const { error } = await sb
    .from('station_reports')
    .insert({ station_id: stationId, kind, ip_hash: who.ipHash, user_id: who.userId ?? null });
  if (error) throw new Error(error.message);
  return true;
}

export async function dbInsertPhoto(stationId: string, publicId: string, userId?: string | null): Promise<boolean> {
  const sb = getSupabase();
  if (!sb) return false;
  const { error } = await sb
    .from('station_photos')
    .insert({ station_id: stationId, public_id: publicId, user_id: userId ?? null });
  if (error) throw new Error(error.message);
  return true;
}

/* ───────────────────────────── accounts ───────────────────────────── */

export interface DbBookmark {
  id: string;
  name: string;
  lat: number;
  lng: number;
  maxKw: number;
}

export async function dbListBookmarks(userId: string): Promise<DbBookmark[] | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb
    .from('bookmarks')
    .select('station_id,name,lat,lng,max_kw')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);
  return ((data as any[]) ?? []).map((r) => ({ id: r.station_id, name: r.name, lat: r.lat, lng: r.lng, maxKw: Number(r.max_kw) }));
}

export async function dbUpsertBookmarks(userId: string, items: DbBookmark[]): Promise<boolean> {
  const sb = getSupabase();
  if (!sb) return false;
  if (items.length === 0) return true;
  const rows = items.map((b) => ({ user_id: userId, station_id: b.id, name: b.name, lat: b.lat, lng: b.lng, max_kw: b.maxKw }));
  const { error } = await sb.from('bookmarks').upsert(rows, { onConflict: 'user_id,station_id' });
  if (error) throw new Error(error.message);
  return true;
}

export async function dbDeleteBookmark(userId: string, stationId: string): Promise<boolean> {
  const sb = getSupabase();
  if (!sb) return false;
  const { error } = await sb.from('bookmarks').delete().eq('user_id', userId).eq('station_id', stationId);
  if (error) throw new Error(error.message);
  return true;
}

/* ───────────────────────────── alerts ───────────────────────────── */

/** Users who bookmarked a station (and the name they saved it under). */
export async function dbBookmarkersOf(stationId: string): Promise<{ userId: string; name: string }[] | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.from('bookmarks').select('user_id,name').eq('station_id', stationId).limit(500);
  if (error) throw new Error(error.message);
  return ((data as any[]) ?? []).map((r) => ({ userId: r.user_id, name: r.name }));
}

/** Email + alert preference from Supabase Auth (service role). */
export async function dbUserContact(userId: string): Promise<{ email: string; name: string; alerts: boolean } | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.auth.admin.getUserById(userId);
  if (error || !data.user?.email) return null;
  const meta = (data.user.user_metadata ?? {}) as Record<string, unknown>;
  return {
    email: data.user.email,
    name: String(meta.display_name ?? '').trim() || data.user.email.split('@')[0],
    alerts: meta.email_alerts !== false, // on unless the user turned it off
  };
}

/**
 * Atomically claims the right to send one alert: returns true (and records it) only if this
 * user hasn't had this alert for this station since `sinceIso`. Prevents duplicate emails.
 */
export async function dbClaimAlert(userId: string, stationId: string, kind: string, sinceIso: string): Promise<boolean> {
  const sb = getSupabase();
  if (!sb) return false;
  const { data, error } = await sb.rpc('claim_alert', { p_user: userId, p_station: stationId, p_kind: kind, p_since: sinceIso });
  if (error) throw new Error(error.message);
  return data === true;
}

/** Counts of a user's contributions, for the account page. */
export async function dbUserStats(userId: string): Promise<{ reports: number; photos: number; bookmarks: number } | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const count = async (table: string) => {
    const { count, error } = await sb.from(table).select('*', { count: 'exact', head: true }).eq('user_id', userId);
    if (error) throw new Error(error.message);
    return count ?? 0;
  };
  const [reports, photos, bookmarks] = await Promise.all([count('station_reports'), count('station_photos'), count('bookmarks')]);
  return { reports, photos, bookmarks };
}

export async function dbIncrementUsage(sku: string, month: string): Promise<number | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.rpc('increment_usage', { p_sku: sku, p_month: month });
  if (error) throw new Error(error.message);
  return Number(data);
}

export async function dbReadUsage(month: string): Promise<Record<string, number> | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.from('api_usage').select('sku,count').eq('month', month);
  if (error) throw new Error(error.message);
  return Object.fromEntries(((data as any[]) ?? []).map((r) => [r.sku, Number(r.count)]));
}
