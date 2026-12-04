/**
 * Monthly request counters for Google Maps Platform SKUs.
 * Server-authoritative: the Google adapter and Places proxy only run while
 * `reserve()` says allowed; otherwise the app silently falls back to Leaflet + Photon.
 * Counters persist in Postgres (api_usage) when configured, otherwise in process memory.
 */
import { dbIncrementUsage, dbReadUsage } from './store';

export const GOOGLE_SKUS = ['maps_dynamic', 'places_autocomplete', 'places_details_essentials'] as const;
export type GoogleSku = (typeof GOOGLE_SKUS)[number];

export const FREE_CAP = Number(process.env.GOOGLE_FREE_CAP ?? 10000);
const SAFETY = Number(process.env.GOOGLE_SAFETY_RATIO ?? 0.8);
export const SOFT_CAP = Math.floor(FREE_CAP * SAFETY);

const mem = new Map<string, number>();

export const currentMonth = () => new Date().toISOString().slice(0, 7);
export const googleKeyConfigured = () => Boolean(process.env.GOOGLE_MAPS_SERVER_KEY || process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY);

export async function readCounts(): Promise<Record<GoogleSku, number>> {
  const month = currentMonth();
  let counts: Record<string, number> | null = null;
  try {
    counts = await dbReadUsage(month);
  } catch {
    counts = null;
  }
  const out = {} as Record<GoogleSku, number>;
  for (const sku of GOOGLE_SKUS) out[sku] = counts?.[sku] ?? mem.get(`${month}:${sku}`) ?? 0;
  return out;
}

/** Atomically count one call; refuses (and does not count) once the soft cap is reached. */
export async function reserve(sku: GoogleSku): Promise<{ allowed: boolean; count: number; cap: number }> {
  if (!googleKeyConfigured()) return { allowed: false, count: 0, cap: SOFT_CAP };
  const month = currentMonth();
  const current = (await readCounts())[sku];
  if (current >= SOFT_CAP) return { allowed: false, count: current, cap: SOFT_CAP };
  let next: number | null = null;
  try {
    next = await dbIncrementUsage(sku, month);
  } catch {
    next = null;
  }
  if (next === null) {
    next = (mem.get(`${month}:${sku}`) ?? 0) + 1;
    mem.set(`${month}:${sku}`, next);
  }
  return { allowed: true, count: next, cap: SOFT_CAP };
}
