/**
 * Crowdsourced verification: status reports + photos.
 * Persists to Postgres via lib/store.ts, or in memory when no DB is configured.
 */
import { createHash } from 'node:crypto';
import {
  dbInsertPhoto,
  dbInsertReport,
  dbRecentReportExists,
  dbReportsAndPhotos,
  type DbPhoto,
  type DbReport,
  type Reporter,
} from './store';
import type { ReportKind, Station, StationStatus } from './types';

const HOUR = 3_600_000;
export const STATUS_WINDOW_MS = 6 * HOUR; // a report overrides the feed status for 6 h
export const VERIFY_WINDOW_MS = 72 * HOUR; // "Verified Working" lasts 72 h
const RATE_WINDOW_MS = 10 * 60_000;

const memReports: (DbReport & { ip: string })[] = [];
const memPhotos: DbPhoto[] = [];

export function hashIp(ip: string): string {
  return createHash('sha256').update(`${process.env.REPORT_SALT ?? 'ampatlas'}:${ip}`).digest('hex').slice(0, 32);
}

export interface Overlay {
  status?: StationStatus;
  verified: boolean;
  lastVerifiedAt: string | null;
  photos: { publicId: string; createdAt: string }[];
}

export function deriveOverlay(reports: DbReport[], photos: DbPhoto[], now = Date.now()): Overlay {
  const recent = reports
    .filter((r) => now - Date.parse(r.created_at) <= VERIFY_WINDOW_MS)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const latest = recent.find((r) => now - Date.parse(r.created_at) <= STATUS_WINDOW_MS);
  const lastOp = recent.find((r) => r.kind === 'operational');
  const lastOff = recent.find((r) => r.kind === 'offline');
  const verified = !!lastOp && (!lastOff || Date.parse(lastOp.created_at) > Date.parse(lastOff.created_at));
  return {
    status: latest ? (latest.kind as StationStatus) : undefined,
    verified,
    lastVerifiedAt: lastOp?.created_at ?? null,
    photos: photos.slice(0, 8).map((p) => ({ publicId: p.public_id, createdAt: p.created_at })),
  };
}

export async function getOverlays(ids: string[]): Promise<Map<string, Overlay>> {
  const since = new Date(Date.now() - VERIFY_WINDOW_MS).toISOString();
  const db = await dbReportsAndPhotos(ids, since);
  const idSet = new Set(ids);
  const reports = db ? db.reports : memReports.filter((r) => idSet.has(r.station_id));
  const photos = db ? db.photos : memPhotos.filter((p) => idSet.has(p.station_id));
  const byStation = new Map<string, { r: DbReport[]; p: DbPhoto[] }>();
  for (const r of reports) {
    if (!byStation.has(r.station_id)) byStation.set(r.station_id, { r: [], p: [] });
    byStation.get(r.station_id)!.r.push(r);
  }
  for (const p of photos) {
    if (!byStation.has(p.station_id)) byStation.set(p.station_id, { r: [], p: [] });
    byStation.get(p.station_id)!.p.push(p);
  }
  const out = new Map<string, Overlay>();
  for (const [id, v] of byStation) out.set(id, deriveOverlay(v.r, v.p));
  return out;
}

export function applyOverlay(s: Station, o: Overlay | undefined): Station {
  if (!o) return s;
  const status = o.status ?? (s.status === 'unknown' && o.verified ? 'operational' : s.status);
  return {
    ...s,
    status,
    verified: o.verified,
    lastVerifiedAt: o.lastVerifiedAt,
    photos: o.photos,
  };
}

/** Signed-in users are rate-limited per account (and credited); anonymous users per hashed IP. */
export async function addReport(
  stationId: string,
  kind: ReportKind,
  who: Reporter,
): Promise<{ ok: true } | { ok: false; reason: 'rate_limited' }> {
  const since = new Date(Date.now() - RATE_WINDOW_MS).toISOString();
  const key = who.userId ? `u:${who.userId}` : who.ipHash;
  const dbHit = await dbRecentReportExists(stationId, who, since);
  const limited = dbHit ?? memReports.some((r) => r.station_id === stationId && r.ip === key && r.created_at >= since);
  if (limited) return { ok: false, reason: 'rate_limited' };
  const stored = await dbInsertReport(stationId, kind, who);
  if (!stored) {
    memReports.push({ station_id: stationId, kind, created_at: new Date().toISOString(), ip: key });
    if (memReports.length > 5000) memReports.splice(0, memReports.length - 5000);
  }
  return { ok: true };
}

export async function addPhoto(stationId: string, publicId: string, userId?: string | null): Promise<void> {
  const stored = await dbInsertPhoto(stationId, publicId, userId);
  if (!stored) memPhotos.unshift({ station_id: stationId, public_id: publicId, created_at: new Date().toISOString() });
}
