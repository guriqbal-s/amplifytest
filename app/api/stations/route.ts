import { after, NextRequest, NextResponse } from 'next/server';
import { TTLCache } from '@/lib/cache';
import { DEMO_STATIONS } from '@/lib/demo';
import { haversineKm, inBounds, parseBbox, snapBboxOut } from '@/lib/geo';
import { isFilterKey, matchesFilter } from '@/lib/filters';
import { fetchOcmBbox, OCM_ATTRIBUTION } from '@/lib/ocm';
import { applyOverlay, getOverlays, type Overlay } from '@/lib/reports';
import { dbEnabled, dbStationsInBbox, dbUpsertStations } from '@/lib/store';
import type { Station, StationsMeta } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_SPAN_DEG = 6;
const MAX_RESULTS = 300;
const RAW_TTL_MS = 10 * 60_000; // OCM/DB payload per snapped bbox

interface Raw {
  stations: Station[];
  sources: string[];
  degraded: boolean;
}
const rawCache = new TTLCache<Raw>(300);

async function loadRaw(snapped: ReturnType<typeof snapBboxOut>): Promise<Raw> {
  const ocmOn = Boolean(process.env.OCM_API_KEY);
  const dbOn = dbEnabled();
  const [db, ocm] = await Promise.allSettled([
    dbOn ? dbStationsInBbox(snapped, null, MAX_RESULTS) : Promise.resolve(null),
    ocmOn ? fetchOcmBbox(snapped, { maxResults: 250 }) : Promise.resolve(null),
  ]);

  const merged = new Map<string, Station>();
  const sources: string[] = [];
  let succeeded = 0;

  if (ocm.status === 'fulfilled' && ocm.value) {
    succeeded++;
    sources.push('open-charge-map');
    for (const s of ocm.value) merged.set(s.id, s);
    if (process.env.SYNC_OCM_TO_DB === 'true' && dbOn) {
      // `after`: a serverless host may freeze the process once the response is sent.
      const fresh = ocm.value;
      after(() => dbUpsertStations(fresh).catch((e) => console.warn('[ocm->db sync]', e.message)));
    }
  }
  if (db.status === 'fulfilled' && db.value) {
    succeeded++;
    sources.push('database');
    // DB rows win on id clashes (they may carry curated tariffs / corrections)
    for (const s of db.value) merged.set(s.id, s);
  }
  if (ocm.status === 'rejected') console.warn('[stations] OCM failed:', ocm.reason?.message ?? ocm.reason);
  if (db.status === 'rejected') console.warn('[stations] DB failed:', db.reason?.message ?? db.reason);

  // Nothing configured, or every configured source failed -> illustrative demo data.
  if (succeeded === 0) {
    return {
      stations: DEMO_STATIONS.filter((s) => inBounds(s.lat, s.lng, snapped)),
      sources: ['demo'],
      degraded: ocmOn || dbOn,
    };
  }
  return { stations: [...merged.values()], sources, degraded: ocm.status === 'rejected' || db.status === 'rejected' };
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const bbox = parseBbox(sp.get('bbox'));
  if (!bbox) return NextResponse.json({ error: 'bbox=west,south,east,north required' }, { status: 400 });

  const filterRaw = sp.get('filter');
  const filter = isFilterKey(filterRaw) ? filterRaw : 'all';
  const lat = Number(sp.get('lat'));
  const lng = Number(sp.get('lng'));
  const ref = sp.has('lat') && sp.has('lng') && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;

  const meta: StationsMeta = { sources: [], count: 0, truncated: false, attribution: OCM_ATTRIBUTION };

  if (bbox.east - bbox.west > MAX_SPAN_DEG || bbox.north - bbox.south > MAX_SPAN_DEG) {
    return NextResponse.json({ stations: [], meta: { ...meta, tooWide: true } });
  }

  const snapped = snapBboxOut(bbox);
  const key = `${snapped.west},${snapped.south},${snapped.east},${snapped.north}`;
  const { value: raw } = await rawCache.wrap(key, RAW_TTL_MS, () => loadRaw(snapped));

  // Live crowd overlay is applied per request (cheap, never cached for long).
  let overlays = new Map<string, Overlay>();
  try {
    overlays = await getOverlays(raw.stations.map((s) => s.id));
  } catch (e) {
    console.warn('[stations] overlay failed:', (e as Error).message);
  }

  let list = raw.stations
    .filter((s) => inBounds(s.lat, s.lng, bbox))
    .map((s) => applyOverlay(s, overlays.get(s.id)))
    .filter((s) => matchesFilter(s, filter))
    .map((s) => ({
      ...s,
      distanceKm: ref ? Math.round(haversineKm(ref.lat, ref.lng, s.lat, s.lng) * 10) / 10 : null,
    }));

  list.sort((a, b) => (ref ? (a.distanceKm ?? 0) - (b.distanceKm ?? 0) : b.maxKw - a.maxKw));
  if (list.length > MAX_RESULTS) {
    list = list.slice(0, MAX_RESULTS);
    meta.truncated = true;
  }
  meta.sources = raw.sources;
  meta.count = list.length;
  meta.degraded = raw.degraded;

  return NextResponse.json(
    { stations: list, meta },
    { headers: { 'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=120' } },
  );
}
