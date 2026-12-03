import { formatKw } from '@/lib/format';
import type { Station } from '@/lib/types';

export const isHighPowerDc = (s: Station) => s.connectors.some((c) => c.current === 'DC' && c.powerKw >= 50);

/** Shared pin markup (Leaflet divIcon + Google AdvancedMarker content). Unknown power shows "—" without a unit. */
export function pinHtml(s: Station, selected: boolean): string {
  const kw = formatKw(s.maxKw);
  const unit = kw === '—' ? '' : '<i>kW</i>';
  return `<div class="aa-pin${selected ? ' is-selected' : ''}" data-status="${s.status}" data-hp="${isHighPowerDc(s)}"><span class="aa-dot"></span><span class="aa-kw">${kw}</span>${unit}</div>`;
}
