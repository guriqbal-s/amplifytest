import type { Bounds } from './types';

export function haversineKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** "west,south,east,north" -> Bounds, or null if malformed / out of range. */
export function parseBbox(raw: string | null): Bounds | null {
  if (!raw) return null;
  const p = raw.split(',').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isFinite(n))) return null;
  const [west, south, east, north] = p;
  if (south < -90 || north > 90 || west < -180 || east > 180 || south >= north || west >= east) return null;
  return { west, south, east, north };
}

/** Snap a bbox outward to a grid so nearby viewports share one cache entry. */
export function snapBboxOut(b: Bounds, grid = 0.1): Bounds {
  const f = (v: number) => Math.floor(v / grid) * grid;
  const c = (v: number) => Math.ceil(v / grid) * grid;
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return {
    west: Math.max(-180, r(f(b.west))),
    south: Math.max(-90, r(f(b.south))),
    east: Math.min(180, r(c(b.east))),
    north: Math.min(90, r(c(b.north))),
  };
}

export function inBounds(lat: number, lng: number, b: Bounds): boolean {
  return lat >= b.south && lat <= b.north && lng >= b.west && lng <= b.east;
}

export function formatKm(km: number | null | undefined): string {
  if (km == null) return '—';
  return km < 10 ? km.toFixed(1) : Math.round(km).toString();
}
