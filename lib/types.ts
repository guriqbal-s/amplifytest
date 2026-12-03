export type PlugType = 'CCS2' | 'Type2AC' | 'BharatAC001' | 'BharatDC001' | 'CHAdeMO' | 'GBT' | 'Other';
export type StationStatus = 'operational' | 'busy' | 'offline' | 'unknown';
export type ReportKind = 'operational' | 'busy' | 'offline';
/** 'leaflet' = free raster map (default), 'vector' = opt-in "Smooth map" (MapLibre), 'google' = gated Google Maps. */
export type EngineKind = 'leaflet' | 'vector' | 'google';

export const PLUG_LABEL: Record<PlugType, string> = {
  CCS2: 'CCS2',
  Type2AC: 'Type 2 AC',
  BharatAC001: 'Bharat AC001',
  BharatDC001: 'Bharat DC001',
  CHAdeMO: 'CHAdeMO',
  GBT: 'GB/T',
  Other: 'Other',
};

export interface Connector {
  plug: PlugType;
  powerKw: number;
  bays: number;
  tariffInrPerKwh: number | null;
  current: 'AC' | 'DC';
}

export interface StationPhoto {
  publicId: string;
  createdAt?: string;
}

export interface Station {
  id: string;
  name: string;
  operator: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  lat: number;
  lng: number;
  status: StationStatus;
  connectors: Connector[];
  maxKw: number;
  distanceKm?: number | null;
  verified: boolean;
  lastVerifiedAt?: string | null;
  photos: StationPhoto[];
  source: 'ocm' | 'db' | 'demo';
}

export type FilterKey = 'all' | 'ccs2' | 'type2' | 'bharatac' | 'bharatdc' | 'dc50' | 'verified';

export const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'ccs2', label: 'CCS2' },
  { key: 'type2', label: 'Type 2 AC' },
  { key: 'bharatac', label: 'Bharat AC001' },
  { key: 'bharatdc', label: 'Bharat DC001' },
  { key: 'dc50', label: '50kW+ DC' },
  { key: 'verified', label: 'Verified Working' },
];

export interface Bounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

export interface GeoResult {
  label: string;
  sublabel?: string;
  lat: number | null;
  lng: number | null;
  placeId?: string;
}

export interface StationsMeta {
  sources: string[];
  count: number;
  truncated: boolean;
  tooWide?: boolean;
  degraded?: boolean;
  attribution: string;
}
