import type { Station } from './types';

/** Power for display. 0 / missing means "unknown" in the feeds, so never show "0.0 kW". */
export function formatKw(kw: number | null | undefined): string {
  if (!kw || kw <= 0 || !Number.isFinite(kw)) return '—';
  return kw >= 10 ? String(Math.round(kw)) : kw.toFixed(1);
}

export const hasKnownPower = (s: Pick<Station, 'maxKw'>) => s.maxKw > 0;

const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * A short locality to tell same-named stations apart ("EESL Charging Station" × 7):
 * the first address part that isn't just the station name, else the town, else the operator.
 */
export function shortArea(s: Pick<Station, 'name' | 'address' | 'city' | 'operator'>): string | null {
  const name = norm(s.name);
  const PLUS_CODE = /^[23456789CFGHJMPQRVWX]{2,8}\+[23456789CFGHJMPQRVWX]{2,3}\b\s*/i; // Google plus code, e.g. "J6JC+MR8"
  const parts = (s.address ?? '')
    .split(',')
    .map((p) => p.trim().replace(PLUS_CODE, '').trim()) // "J6JC+MR8 Lodhi Rd" → "Lodhi Rd"; bare code → ""
    .filter((p) => p && !/^\d{5,6}$/.test(p) && norm(p) !== name && !name.includes(norm(p))); // drop PIN codes / the name itself
  const pick = parts[0] ?? s.city ?? s.operator;
  if (!pick) return null;
  return pick.length > 32 ? `${pick.slice(0, 31)}…` : pick;
}

/** Names that occur more than once in a list (so only those get the locality suffix). */
export function duplicateNames(list: Pick<Station, 'name'>[]): Set<string> {
  const seen = new Map<string, number>();
  for (const s of list) seen.set(norm(s.name), (seen.get(norm(s.name)) ?? 0) + 1);
  return new Set([...seen].filter(([, n]) => n > 1).map(([k]) => k));
}

export const isDuplicateName = (dupes: Set<string>, name: string) => dupes.has(norm(name));
