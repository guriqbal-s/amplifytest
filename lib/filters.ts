import type { FilterKey, Station } from './types';

export function matchesFilter(s: Station, f: FilterKey): boolean {
  switch (f) {
    case 'all':
      return true;
    case 'ccs2':
      return s.connectors.some((c) => c.plug === 'CCS2');
    case 'type2':
      return s.connectors.some((c) => c.plug === 'Type2AC');
    case 'bharatac':
      return s.connectors.some((c) => c.plug === 'BharatAC001');
    case 'bharatdc':
      return s.connectors.some((c) => c.plug === 'BharatDC001');
    case 'dc50':
      return s.connectors.some((c) => c.current === 'DC' && c.powerKw >= 50);
    case 'verified':
      return s.verified;
  }
}

export const isFilterKey = (v: string | null): v is FilterKey =>
  v !== null && ['all', 'ccs2', 'type2', 'bharatac', 'bharatdc', 'dc50', 'verified'].includes(v);
