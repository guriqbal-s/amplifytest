/**
 * OCPI 2.2.1 / CPO real-time feed stubs.
 *
 * Nothing here is wired to a live operator yet — these are the typed seams for
 * when a Charge Point Operator grants access. Intended flow:
 *   CPO --(OCPI push)--> POST /api/webhooks/ocpi --> mapEvseStatus() --> station_reports (source='cpo')
 */
import type { ReportKind, StationStatus } from './types';

/** OCPI EVSE status values (subset of 2.2.1 `Status` enum). */
export type OcpiEvseStatus =
  | 'AVAILABLE'
  | 'BLOCKED'
  | 'CHARGING'
  | 'INOPERATIVE'
  | 'OUTOFORDER'
  | 'PLANNED'
  | 'REMOVED'
  | 'RESERVED'
  | 'UNKNOWN';

export interface OcpiConnector {
  id: string;
  standard: string; // e.g. IEC_62196_T2_COMBO
  format: 'SOCKET' | 'CABLE';
  power_type: 'AC_1_PHASE' | 'AC_3_PHASE' | 'DC';
  max_voltage: number;
  max_amperage: number;
  max_electric_power?: number; // W
  tariff_ids?: string[];
}

export interface OcpiEvse {
  uid: string;
  evse_id?: string;
  status: OcpiEvseStatus;
  connectors: OcpiConnector[];
  last_updated: string;
}

export interface OcpiLocation {
  country_code: string;
  party_id: string;
  id: string;
  name?: string;
  address: string;
  city: string;
  coordinates: { latitude: string; longitude: string };
  evses?: OcpiEvse[];
  last_updated: string;
}

/** Contract a CPO integration implements. */
export interface CpoFeed {
  readonly name: string;
  verifyWebhook(headers: Headers, rawBody: string): Promise<boolean>;
  parseLocations(rawBody: string): OcpiLocation[];
}

export function mapEvseStatus(s: OcpiEvseStatus): StationStatus {
  switch (s) {
    case 'AVAILABLE':
    case 'RESERVED':
      return 'operational';
    case 'CHARGING':
    case 'BLOCKED':
      return 'busy';
    case 'INOPERATIVE':
    case 'OUTOFORDER':
    case 'REMOVED':
      return 'offline';
    default:
      return 'unknown';
  }
}

export function evseToReportKind(s: OcpiEvseStatus): ReportKind | null {
  const m = mapEvseStatus(s);
  return m === 'unknown' ? null : m;
}
