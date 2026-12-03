import { NextRequest, NextResponse } from 'next/server';
import { TTLCache } from '@/lib/cache';
import { fetchElevations, fetchWeather, type Weather } from '@/lib/conditions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const weatherCache = new TTLCache<Weather>(2000);
const elevCache = new TTLCache<number>(20000);

function point(lat: string | null, lng: string | null) {
  const p = { lat: Number(lat), lng: Number(lng) };
  return lat && lng && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 ? p : null;
}

/** Elevation per point, cached ~forever (terrain doesn't move); unknown points fetched in one batch. */
async function elevations(pts: { lat: number; lng: number }[]): Promise<{ m: (number | null)[]; source: string | null }> {
  const keys = pts.map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`);
  const m: (number | null)[] = keys.map((k) => elevCache.get(k) ?? null);
  const missing = pts.filter((_, i) => m[i] === null);
  if (!missing.length) return { m, source: 'cache' };
  try {
    const got = await fetchElevations(missing);
    let j = 0;
    keys.forEach((k, i) => {
      if (m[i] === null) {
        m[i] = got.m[j++];
        elevCache.set(k, m[i]!, 30 * 86_400_000);
      }
    });
    return { m, source: got.source };
  } catch {
    return { m, source: null };
  }
}

/**
 * GET /api/conditions?lat=&lng=[&fromLat=&fromLng=]
 * Weather now at the charger (Open-Meteo, cached 15 min) and its elevation; with the user's
 * position, also the climb to get there (uphill drains an EV battery faster).
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const at = point(sp.get('lat'), sp.get('lng'));
  if (!at) return NextResponse.json({ error: 'lat & lng required' }, { status: 400 });
  const from = point(sp.get('fromLat'), sp.get('fromLng'));

  const [weather, elev] = await Promise.all([
    weatherCache
      .wrap(`${at.lat.toFixed(2)},${at.lng.toFixed(2)}`, 15 * 60_000, () => fetchWeather(at.lat, at.lng))
      .then((r) => r.value)
      .catch(() => null),
    elevations(from ? [at, from] : [at]),
  ]);

  const stationM = elev.m[0];
  const fromM = from ? elev.m[1] : null;
  return NextResponse.json(
    {
      weather,
      elevation: {
        stationM,
        fromM,
        climbM: stationM != null && fromM != null ? stationM - fromM : null,
        source: elev.source,
      },
      attribution: 'Weather data by Open-Meteo.com (CC BY 4.0)',
    },
    { headers: { 'Cache-Control': from ? 'private, max-age=300' : 'public, s-maxage=900, stale-while-revalidate=3600' } },
  );
}
