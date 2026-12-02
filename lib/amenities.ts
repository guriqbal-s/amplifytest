/**
 * Amenities around a charger, from OpenStreetMap via the Overpass API (free, no key).
 * Data © OpenStreetMap contributors (ODbL).
 */
import { haversineKm } from './geo';

/* eslint-disable @typescript-eslint/no-explicit-any */

export type AmenityCategory = 'food' | 'cafe' | 'restroom' | 'shop' | 'pharmacy' | 'atm' | 'lodging' | 'fuel';

export const AMENITY_LABEL: Record<AmenityCategory, string> = {
  food: 'Food',
  cafe: 'Café',
  restroom: 'Restrooms',
  shop: 'Shops',
  pharmacy: 'Pharmacy',
  atm: 'ATM / Bank',
  lodging: 'Stay',
  fuel: 'Fuel',
};

export const AMENITY_ORDER = Object.keys(AMENITY_LABEL) as AmenityCategory[];

export interface Amenity {
  id: string;
  category: AmenityCategory;
  name: string;
  lat: number;
  lng: number;
  distanceM: number;
  walkMin: number;
  hours?: string;
}

export const OSM_ATTRIBUTION = '© OpenStreetMap contributors (ODbL)';

export function buildQuery(lat: number, lng: number, radiusM: number): string {
  const a = `(around:${radiusM},${lat},${lng})`;
  return `[out:json][timeout:25];(
nwr${a}[amenity~"^(restaurant|fast_food|food_court|cafe|toilets|pharmacy|atm|bank|fuel)$"];
nwr${a}[shop~"^(convenience|supermarket|mall|department_store)$"];
nwr${a}[tourism~"^(hotel|guest_house|hostel|motel)$"];
);out center tags 120;`;
}

function categorize(t: Record<string, string>): AmenityCategory | null {
  switch (t.amenity) {
    case 'restaurant':
    case 'fast_food':
    case 'food_court':
      return 'food';
    case 'cafe':
      return 'cafe';
    case 'toilets':
      return 'restroom';
    case 'pharmacy':
      return 'pharmacy';
    case 'atm':
    case 'bank':
      return 'atm';
    case 'fuel':
      return 'fuel';
  }
  if (t.shop) return 'shop';
  if (t.tourism) return 'lodging';
  return null;
}

const FALLBACK_NAME: Record<AmenityCategory, string> = {
  food: 'Restaurant',
  cafe: 'Café',
  restroom: 'Public restroom',
  shop: 'Shop',
  pharmacy: 'Pharmacy',
  atm: 'ATM / Bank',
  lodging: 'Lodging',
  fuel: 'Fuel station',
};

export function parseOverpass(json: any, lat: number, lng: number, perCategory = 8): Amenity[] {
  const out: Amenity[] = [];
  for (const el of json?.elements ?? []) {
    const t = (el.tags ?? {}) as Record<string, string>;
    const category = categorize(t);
    const eLat = el.lat ?? el.center?.lat;
    const eLng = el.lon ?? el.center?.lon;
    if (!category || typeof eLat !== 'number' || typeof eLng !== 'number') continue;
    const distanceM = Math.round(haversineKm(lat, lng, eLat, eLng) * 1000);
    out.push({
      id: `${el.type}/${el.id}`,
      category,
      name: t.name ?? t['name:en'] ?? t.brand ?? FALLBACK_NAME[category],
      lat: eLat,
      lng: eLng,
      distanceM,
      walkMin: Math.max(1, Math.round(distanceM / 80)), // ~4.8 km/h
      hours: t.opening_hours,
    });
  }
  out.sort((a, b) => a.distanceM - b.distanceM);
  const counts: Partial<Record<AmenityCategory, number>> = {};
  return out.filter((a) => {
    counts[a.category] = (counts[a.category] ?? 0) + 1;
    return counts[a.category]! <= perCategory;
  });
}
