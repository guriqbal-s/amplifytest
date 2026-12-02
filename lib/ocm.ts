/**
 * Open Charge Map adapter. Data licence: CC BY 4.0 — attribution is required
 * (see OCM_ATTRIBUTION). The API key is only ever used server-side.
 * Relative imports only: this file is also used by scripts/seed-india.ts.
 */
import type { Bounds, Connector, PlugType, Station, StationStatus } from './types';

export const OCM_ATTRIBUTION = 'Charger data © Open Charge Map contributors (CC BY 4.0)';
const OCM_BASE = process.env.OCM_BASE_URL ?? 'https://api.openchargemap.io/v3/poi';

/* eslint-disable @typescript-eslint/no-explicit-any */

function mapPlug(ct: any): PlugType {
  const text = `${ct?.Title ?? ''} ${ct?.FormalName ?? ''}`.toLowerCase();
  if (/bharat/.test(text)) return /dc/.test(text) ? 'BharatDC001' : 'BharatAC001';
  if (/gb\/t|gbt/.test(text)) return 'GBT';
  if (/chademo/.test(text)) return 'CHAdeMO';
  if (/combo 1|type 1.*combo/.test(text)) return 'Other';
  if (/ccs|combo 2|combo/.test(text)) return 'CCS2';
  if (/type 2|iec 62196-2 type 2|mennekes/.test(text)) return 'Type2AC';
  switch (ct?.ID) {
    case 33:
      return 'CCS2';
    case 25:
    case 1036:
      return 'Type2AC';
    case 2:
      return 'CHAdeMO';
    default:
      return 'Other';
  }
}

const DC_PLUGS: PlugType[] = ['CCS2', 'CHAdeMO', 'BharatDC001'];

function mapStatus(id: number | null | undefined): StationStatus {
  switch (id) {
    case 10:
    case 50:
    case 75:
      return 'operational';
    case 20:
      return 'busy';
    case 30:
    case 100:
    case 150:
    case 210:
      return 'offline';
    default:
      return 'unknown';
  }
}

export function parseTariffInr(usageCost: string | null | undefined): number | null {
  if (!usageCost) return null;
  const m =
    usageCost.match(/(?:₹|rs\.?|inr)\s*(\d+(?:\.\d+)?)/i) ?? usageCost.match(/(\d+(?:\.\d+)?)\s*(?:₹|rs\.?|inr)/i);
  return m ? Number(m[1]) : null;
}

export function normalizeOcm(poi: any): Station | null {
  const a = poi?.AddressInfo;
  if (!a || typeof a.Latitude !== 'number' || typeof a.Longitude !== 'number') return null;
  const tariff = parseTariffInr(poi.UsageCost);

  const grouped = new Map<string, Connector>();
  for (const c of poi.Connections ?? []) {
    const plug = mapPlug(c.ConnectionType);
    const kw = Number(c.PowerKW ?? (c.Amps && c.Voltage ? (c.Amps * c.Voltage) / 1000 : 0)) || 0;
    // OCM has data-entry errors (e.g. 1,000,000 kW). Nothing above 1 MW is a real
    // EV charger here, so treat it as unknown rather than ranking it "fastest".
    const powerKw = kw > 0 && kw <= 1000 ? Math.round(kw * 10) / 10 : 0;
    const dcTitle = /dc/i.test(c.CurrentType?.Title ?? '');
    const current: 'AC' | 'DC' = dcTitle || DC_PLUGS.includes(plug) ? 'DC' : 'AC';
    const key = `${plug}:${powerKw}`;
    const prev = grouped.get(key);
    const bays = Number(c.Quantity) > 0 ? Number(c.Quantity) : 1;
    if (prev) prev.bays += bays;
    else grouped.set(key, { plug, powerKw, bays, tariffInrPerKwh: tariff, current });
  }
  const connectors = [...grouped.values()].sort((x, y) => y.powerKw - x.powerKw);

  return {
    id: `ocm-${poi.ID}`,
    name: a.Title ?? 'Charging station',
    operator: poi.OperatorInfo?.Title ?? null,
    address: [a.AddressLine1, a.Town, a.StateOrProvince, a.Postcode].filter(Boolean).join(', ') || null,
    city: a.Town ?? null,
    state: a.StateOrProvince ?? null,
    country: a.Country?.ISOCode ?? null,
    lat: a.Latitude,
    lng: a.Longitude,
    status: mapStatus(poi.StatusType?.ID),
    connectors,
    maxKw: connectors.reduce((m, c) => Math.max(m, c.powerKw), 0),
    verified: false,
    lastVerifiedAt: null,
    photos: [],
    source: 'ocm',
  };
}

export async function fetchOcmBbox(b: Bounds, opts: { maxResults?: number; signal?: AbortSignal } = {}): Promise<Station[]> {
  const key = process.env.OCM_API_KEY;
  if (!key) return [];
  const params = new URLSearchParams({
    output: 'json',
    boundingbox: `(${b.south},${b.west}),(${b.north},${b.east})`,
    maxresults: String(opts.maxResults ?? 250),
    // compact=false keeps nested ConnectionType / StatusType titles (needed for plug mapping)
    compact: 'false',
    verbose: 'false',
  });
  const res = await fetch(`${OCM_BASE}?${params}`, {
    headers: { 'X-API-Key': key, 'User-Agent': 'AmpAtlas/0.1' },
    signal: opts.signal ?? AbortSignal.timeout(9000),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`OCM ${res.status}`);
  const json = (await res.json()) as any[];
  return json.map(normalizeOcm).filter((s): s is Station => s !== null);
}
