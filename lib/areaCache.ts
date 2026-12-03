/**
 * Client-side station loading strategy:
 *  - fetch a padded area (~2× the screen each way), snapped to the server's 0.1° grid, so small pans
 *    need no request at all and padded requests hit the server's own bbox cache;
 *  - remember recent areas (LRU, short TTL), so returning to a place is instant;
 *  - the list derives "in view, nearest first" locally from whatever area data we hold.
 */
import { haversineKm, inBounds, snapBboxOut } from './geo';
import type { Bounds, FilterKey, Station, StationsMeta } from './types';

const MAX_SPAN_DEG = 6; // server limit
const TTL_MS = 3 * 60_000;
const MAX_ENTRIES = 12;

export interface AreaData {
  key: string;
  box: Bounds;
  filter: FilterKey;
  stations: Station[];
  meta: StationsMeta;
  at: number;
}

export const contains = (outer: Bounds, inner: Bounds) =>
  inner.west >= outer.west && inner.east <= outer.east && inner.south >= outer.south && inner.north <= outer.north;

/** The area to request for a viewport: padded by `pad` × its size on each side, grid-snapped, within server limits. */
export function paddedArea(v: Bounds, pad = 0.5): Bounds {
  const w = v.east - v.west;
  const h = v.north - v.south;
  const grown = { west: v.west - w * pad, east: v.east + w * pad, south: v.south - h * pad, north: v.north + h * pad };
  const box = snapBboxOut(grown);
  if (box.east - box.west > MAX_SPAN_DEG || box.north - box.south > MAX_SPAN_DEG) return snapBboxOut(v);
  return box;
}

const lru = new Map<string, AreaData>();

export const areaKey = (box: Bounds, filter: FilterKey) => `${filter}|${box.west},${box.south},${box.east},${box.north}`;

/** A fresh cached area for this filter that fully covers the viewport, if any. */
export function findCovering(view: Bounds, filter: FilterKey): AreaData | null {
  const now = Date.now();
  for (const [k, e] of lru) {
    if (now - e.at > TTL_MS) {
      lru.delete(k);
      continue;
    }
    if (e.filter === filter && contains(e.box, view) && !e.meta.truncated) return e;
  }
  return null;
}

export function remember(e: AreaData) {
  lru.delete(e.key);
  lru.set(e.key, e);
  while (lru.size > MAX_ENTRIES) lru.delete(lru.keys().next().value!);
}

/** Drop everything (after a report/photo, so status overlays refresh). */
export const forgetAll = () => lru.clear();

/** Stations inside the viewport, with distance from `ref`, nearest first. */
export function inView(stations: Station[], view: Bounds, ref: { lat: number; lng: number }): Station[] {
  return stations
    .filter((s) => inBounds(s.lat, s.lng, view))
    .map((s) => ({ ...s, distanceKm: Math.round(haversineKm(ref.lat, ref.lng, s.lat, s.lng) * 10) / 10 }))
    .sort((a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0));
}
