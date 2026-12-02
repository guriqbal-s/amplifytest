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

export async function dbRecentReportExists(stationId: string, ipHash: string, sinceIso: string): Promise<boolean | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { count, error } = await sb
    .from('station_reports')
    .select('id', { count: 'exact', head: true })
    .eq('station_id', stationId)
    .eq('ip_hash', ipHash)
    .gte('created_at', sinceIso);
  if (error) throw new Error(error.message);
  return (count ?? 0) > 0;
}

export async function dbInsertReport(stationId: string, kind: ReportKind, ipHash: string): Promise<boolean> {
  const sb = getSupabase();
  if (!sb) return false;
  const { error } = await sb.from('station_reports').insert({ station_id: stationId, kind, ip_hash: ipHash });
  if (error) throw new Error(error.message);
  return true;
}

export async function dbInsertPhoto(stationId: string, publicId: string): Promise<boolean> {
  const sb = getSupabase();
  if (!sb) return false;
  const { error } = await sb.from('station_photos').insert({ station_id: stationId, public_id: publicId });
  if (error) throw new Error(error.message);
  return true;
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
