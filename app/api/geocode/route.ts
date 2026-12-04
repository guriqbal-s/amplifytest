import { NextRequest, NextResponse } from 'next/server';
import { TTLCache } from '@/lib/cache';
import { reserve } from '@/lib/usage';
import type { GeoResult } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* eslint-disable @typescript-eslint/no-explicit-any */

const PHOTON = process.env.PHOTON_BASE_URL ?? 'https://photon.komoot.io/api/';
const NOMINATIM = process.env.NOMINATIM_BASE_URL ?? 'https://nominatim.openstreetmap.org/search';
const UA = process.env.NOMINATIM_USER_AGENT ?? 'AmpAtlas/0.1 (set NOMINATIM_USER_AGENT with a contact)';
const TTL = 60 * 60_000;

const cache = new TTLCache<{ results: GeoResult[]; provider: string }>(2000);

async function photon(q: string, lat: number, lon: number): Promise<GeoResult[]> {
  const url = new URL(PHOTON);
  url.searchParams.set('q', q);
  url.searchParams.set('limit', '6');
  url.searchParams.set('lang', 'en');
  url.searchParams.set('lat', String(lat));
  url.searchParams.set('lon', String(lon));
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(4500), cache: 'no-store' });
  if (!res.ok) throw new Error(`photon ${res.status}`);
  const json = await res.json();
  return (json.features ?? []).map((f: any): GeoResult => {
    const p = f.properties ?? {};
    const label = p.name ?? p.street ?? p.city ?? 'Unnamed place';
    const sub = [p.district ?? p.city, p.state, p.country].filter((x) => x && x !== label).join(', ');
    return { label, sublabel: sub || undefined, lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] };
  });
}

async function nominatim(q: string): Promise<GeoResult[]> {
  const url = new URL(NOMINATIM);
  url.searchParams.set('q', q);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('limit', '6');
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(6000), cache: 'no-store' });
  if (!res.ok) throw new Error(`nominatim ${res.status}`);
  const rows = (await res.json()) as any[];
  return rows.map((r) => {
    const [head, ...rest] = String(r.display_name).split(', ');
    return { label: head, sublabel: rest.slice(0, 3).join(', '), lat: Number(r.lat), lng: Number(r.lon) };
  });
}

/** Open-Meteo Geocoding (GeoNames-based, no key): third free fallback; cities/towns, not streets. */
const OPEN_METEO_GEO = process.env.OPEN_METEO_GEOCODING_URL ?? 'https://geocoding-api.open-meteo.com/v1/search';
async function openMeteoGeocode(q: string): Promise<GeoResult[]> {
  const url = new URL(OPEN_METEO_GEO);
  url.searchParams.set('name', q);
  url.searchParams.set('count', '6');
  url.searchParams.set('language', 'en');
  url.searchParams.set('format', 'json');
  const res = await fetch(url, { signal: AbortSignal.timeout(5000), cache: 'no-store' });
  if (!res.ok) throw new Error(`open-meteo geocoding ${res.status}`);
  const json = await res.json();
  return ((json.results ?? []) as any[]).map((r) => ({
    label: r.name,
    sublabel: [r.admin2, r.admin1, r.country].filter((x: unknown) => x && x !== r.name).join(', ') || undefined,
    lat: Number(r.latitude),
    lng: Number(r.longitude),
  }));
}

function googleKey() {
  return process.env.GOOGLE_MAPS_SERVER_KEY || process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
}

async function googleAutocomplete(q: string, session: string, lat: number, lon: number): Promise<GeoResult[]> {
  const res = await fetch('https://places.googleapis.com/v1/places:autocomplete', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': googleKey()!,
      'X-Goog-FieldMask':
        'suggestions.placePrediction.placeId,suggestions.placePrediction.structuredFormat',
    },
    body: JSON.stringify({
      input: q,
      sessionToken: session,
      languageCode: 'en',
      locationBias: { circle: { center: { latitude: lat, longitude: lon }, radius: 50000 } },
    }),
    signal: AbortSignal.timeout(4500),
  });
  if (!res.ok) throw new Error(`google autocomplete ${res.status}`);
  const json = await res.json();
  return (json.suggestions ?? [])
    .filter((s: any) => s.placePrediction)
    .map((s: any): GeoResult => ({
      label: s.placePrediction.structuredFormat?.mainText?.text ?? 'Place',
      sublabel: s.placePrediction.structuredFormat?.secondaryText?.text,
      lat: null,
      lng: null,
      placeId: s.placePrediction.placeId,
    }));
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const lat = Number(sp.get('lat') ?? 22.5);
  const lon = Number(sp.get('lon') ?? 79);
  const session = sp.get('session') ?? '';

  // --- Google Place Details (Essentials fields only: location) — ends a billing session
  const detailsId = sp.get('details');
  if (detailsId) {
    if (!/^[\w-]{10,200}$/.test(detailsId)) return NextResponse.json({ error: 'bad id' }, { status: 400 });
    const gate = await reserve('places_details_essentials');
    if (!gate.allowed) return NextResponse.json({ error: 'google_cap' }, { status: 429 });
    const url = new URL(`https://places.googleapis.com/v1/places/${detailsId}`);
    if (session) url.searchParams.set('sessionToken', session);
    const r = await fetch(url, {
      headers: { 'X-Goog-Api-Key': googleKey()!, 'X-Goog-FieldMask': 'location,displayName' },
      signal: AbortSignal.timeout(4500),
    });
    if (!r.ok) return NextResponse.json({ error: 'details_failed' }, { status: 502 });
    const d = await r.json();
    return NextResponse.json({
      label: d.displayName?.text ?? 'Place',
      lat: d.location?.latitude,
      lng: d.location?.longitude,
    });
  }

  const q = (sp.get('q') ?? '').trim();
  if (q.length < 2 || q.length > 120) return NextResponse.json({ results: [], provider: 'none' });

  // --- Google Places Autocomplete (session based), gated by monthly counters
  let fellBack: string | undefined;
  if (sp.get('provider') === 'google') {
    if (!googleKey()) fellBack = 'no_key';
    else {
      // count once per session (first keystroke batch), not per request
      const gate = sp.get('new') === '1' ? await reserve('places_autocomplete') : { allowed: true };
      if (!gate.allowed) fellBack = 'google_cap';
      else {
        try {
          const results = await googleAutocomplete(q, session, lat, lon);
          return NextResponse.json({ results, provider: 'google' });
        } catch (e) {
          console.warn('[geocode] google failed:', (e as Error).message);
          fellBack = 'google_error';
        }
      }
    }
  }

  // --- Photon -> Nominatim -> Open-Meteo Geocoding (all free, cached)
  const key = `${q.toLowerCase()}|${lat.toFixed(1)},${lon.toFixed(1)}`;
  try {
    const { value } = await cache.wrap(key, TTL, async () => {
      try {
        return { results: await photon(q, lat, lon), provider: 'photon' };
      } catch {
        try {
          return { results: await nominatim(q), provider: 'nominatim' };
        } catch {
          return { results: await openMeteoGeocode(q), provider: 'open-meteo' };
        }
      }
    });
    return NextResponse.json(
      { ...value, fellBack },
      { headers: { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400' } },
    );
  } catch {
    return NextResponse.json({ results: [], provider: 'none', error: 'geocoders_unavailable' }, { status: 502 });
  }
}
