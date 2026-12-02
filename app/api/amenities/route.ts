import { NextRequest, NextResponse } from 'next/server';
import { TTLCache } from '@/lib/cache';
import { buildQuery, OSM_ATTRIBUTION, parseOverpass, type Amenity } from '@/lib/amenities';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ENDPOINTS = [
  process.env.OVERPASS_URL ?? 'https://overpass-api.de/api/interpreter',
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const UA = process.env.NOMINATIM_USER_AGENT ?? 'AmpAtlas/0.1';
const cache = new TTLCache<Amenity[]>(1500);

// Public Overpass servers often queue requests for 20–30 s, so allow 30 s and
// race all mirrors in parallel: the first good answer wins, the rest are aborted.
const TIMEOUT_MS = 30_000;

async function query(q: string) {
  const losers = new AbortController();
  try {
    return await Promise.any(
      [...new Set(ENDPOINTS)].map(async (url) => {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA },
          body: new URLSearchParams({ data: q }),
          signal: AbortSignal.any([losers.signal, AbortSignal.timeout(TIMEOUT_MS)]),
          cache: 'no-store',
        });
        if (!res.ok) throw new Error(`overpass ${res.status}`);
        return await res.json();
      }),
    );
  } finally {
    losers.abort();
  }
}

/** GET /api/amenities?lat=&lng=&r=400 — POIs around a station, cached 24 h (OSM changes slowly). */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const lat = Number(sp.get('lat'));
  const lng = Number(sp.get('lng'));
  const r = Math.min(800, Math.max(150, Number(sp.get('r') ?? 400) || 400));
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return NextResponse.json({ error: 'lat & lng required' }, { status: 400 });
  }
  const key = `${lat.toFixed(4)},${lng.toFixed(4)},${r}`;
  try {
    const { value } = await cache.wrap(key, 24 * 3_600_000, async () =>
      parseOverpass(await query(buildQuery(lat, lng, r)), lat, lng),
    );
    return NextResponse.json(
      { amenities: value, radiusM: r, attribution: OSM_ATTRIBUTION },
      { headers: { 'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=604800' } },
    );
  } catch {
    return NextResponse.json({ amenities: [], radiusM: r, error: 'amenities_unavailable' }, { status: 502 });
  }
}
