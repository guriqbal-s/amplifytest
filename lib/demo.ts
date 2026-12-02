/**
 * Illustrative sample stations so the app renders end-to-end with zero API keys.
 * Names, positions and tariffs are placeholders, NOT real charger data.
 */
import type { Connector, PlugType, Station, StationStatus } from './types';

const c = (plug: PlugType, powerKw: number, bays: number, tariff: number | null): Connector => ({
  plug,
  powerKw,
  bays,
  tariffInrPerKwh: tariff,
  current: plug === 'CCS2' || plug === 'CHAdeMO' || plug === 'BharatDC001' ? 'DC' : 'AC',
});

const s = (
  n: number,
  name: string,
  operator: string,
  city: string,
  state: string,
  lat: number,
  lng: number,
  status: StationStatus,
  connectors: Connector[],
): Station => ({
  id: `demo-${n}`,
  name,
  operator,
  address: `${city}, ${state}`,
  city,
  state,
  country: 'IN',
  lat,
  lng,
  status,
  connectors,
  maxKw: Math.max(...connectors.map((x) => x.powerKw)),
  verified: false,
  lastVerifiedAt: null,
  photos: [],
  source: 'demo',
});

export const DEMO_STATIONS: Station[] = [
  s(1, 'Connaught Place Fast Hub', 'Demo Operator A', 'New Delhi', 'Delhi', 28.6315, 77.2167, 'operational', [c('CCS2', 60, 2, 18), c('Type2AC', 22, 2, 12)]),
  s(2, 'Aerocity Charge Bay', 'Demo Operator B', 'New Delhi', 'Delhi', 28.5562, 77.1, 'busy', [c('CCS2', 120, 4, 21), c('CHAdeMO', 50, 1, 19)]),
  s(3, 'Gurugram Cyber Hub', 'Demo Operator A', 'Gurugram', 'Haryana', 28.4950, 77.0890, 'operational', [c('CCS2', 30, 2, 16), c('BharatDC001', 15, 2, 14)]),
  s(4, 'Noida Sector 18 AC Point', 'Demo Operator C', 'Noida', 'Uttar Pradesh', 28.5700, 77.3219, 'offline', [c('Type2AC', 7.4, 4, 9), c('BharatAC001', 3.3, 2, 8)]),
  s(5, 'BKC Supercharge', 'Demo Operator B', 'Mumbai', 'Maharashtra', 19.0659, 72.8683, 'operational', [c('CCS2', 150, 4, 24), c('Type2AC', 22, 2, 13)]),
  s(6, 'Andheri East Hub', 'Demo Operator A', 'Mumbai', 'Maharashtra', 19.1136, 72.8697, 'operational', [c('CCS2', 60, 2, 19)]),
  s(7, 'Koramangala Charge Stop', 'Demo Operator C', 'Bengaluru', 'Karnataka', 12.9352, 77.6245, 'operational', [c('CCS2', 60, 2, 17), c('Type2AC', 11, 2, 11)]),
  s(8, 'Whitefield Tech Park', 'Demo Operator B', 'Bengaluru', 'Karnataka', 12.9698, 77.75, 'busy', [c('CCS2', 90, 3, 20), c('BharatDC001', 15, 2, 13)]),
  s(9, 'HITEC City Fast Charge', 'Demo Operator A', 'Hyderabad', 'Telangana', 17.4435, 78.3772, 'operational', [c('CCS2', 120, 4, 22)]),
  s(10, 'T. Nagar Public AC', 'Demo Operator C', 'Chennai', 'Tamil Nadu', 13.0418, 80.2341, 'unknown', [c('Type2AC', 22, 2, 10)]),
  s(11, 'Hinjewadi Phase 1', 'Demo Operator B', 'Pune', 'Maharashtra', 18.5912, 73.7389, 'operational', [c('CCS2', 60, 2, 18), c('CHAdeMO', 50, 1, 18)]),
  s(12, 'Jaipur Highway Plaza (NH48)', 'Demo Operator A', 'Jaipur', 'Rajasthan', 26.9124, 75.7873, 'operational', [c('CCS2', 120, 2, 23)]),
  s(13, 'Kochi Marine Drive', 'Demo Operator C', 'Kochi', 'Kerala', 9.9816, 76.2754, 'operational', [c('Type2AC', 22, 2, 11), c('BharatAC001', 3.3, 2, 8)]),
  s(14, 'Kolkata Salt Lake DC', 'Demo Operator B', 'Kolkata', 'West Bengal', 22.5867, 88.4171, 'offline', [c('CCS2', 60, 2, 17)]),
];
