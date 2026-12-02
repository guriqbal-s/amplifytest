import { NextRequest, NextResponse } from 'next/server';
import { TTLCache } from '@/lib/cache';
import { haversineKm } from '@/lib/geo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const OSRM = process.env.OSRM_BASE_URL ?? 'https://router.project-osrm.org';
const cache = new TTLCache<{ distanceKm: number; durationMin: number; estimated: boolean }>(2000);

function pt(raw: string | null): [number, number] | null {
  if (!raw) return null;
  const [lat, lng] = raw.split(',').map(Number);
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lat, lng] : null;
}

/** Driving distance + ETA. OSRM public demo server is fair-use only; set OSRM_BASE_URL to self-host. */
export async function GET(req: NextRequest) {
  const from = pt(req.nextUrl.searchParams.get('from'));
  const to = pt(req.nextUrl.searchParams.get('to'));
  if (!from || !to) return NextResponse.json({ error: 'from=lat,lng&to=lat,lng required' }, { status: 400 });

  const key = `${from[0].toFixed(3)},${from[1].toFixed(3)}>${to[0].toFixed(4)},${to[1].toFixed(4)}`;
  const { value } = await cache.wrap(key, 5 * 60_000, async () => {
    try {
      const url = `${OSRM}/route/v1/driving/${from[1]},${from[0]};${to[1]},${to[0]}?overview=false`;
      const res = await fetch(url, { signal: AbortSignal.timeout(5000), cache: 'no-store' });
      const json = await res.json();
      const r = json.routes?.[0];
      if (!res.ok || !r) throw new Error('osrm');
      return { distanceKm: Math.round(r.distance / 100) / 10, durationMin: Math.round(r.duration / 60), estimated: false };
    } catch {
      // straight line x 1.35 road factor at ~35 km/h urban average
      const d = haversineKm(from[0], from[1], to[0], to[1]) * 1.35;
      return { distanceKm: Math.round(d * 10) / 10, durationMin: Math.round((d / 35) * 60), estimated: true };
    }
  });
  return NextResponse.json(value, { headers: { 'Cache-Control': 'public, s-maxage=300' } });
}
