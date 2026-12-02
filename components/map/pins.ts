import type { Station } from '@/lib/types';

export const isHighPowerDc = (s: Station) => s.connectors.some((c) => c.current === 'DC' && c.powerKw >= 50);

/** Shared pin markup (Leaflet divIcon + Google AdvancedMarker content). */
export function pinHtml(s: Station, selected: boolean): string {
  const kw = s.maxKw >= 10 ? Math.round(s.maxKw) : s.maxKw.toFixed(1);
  return `<div class="aa-pin${selected ? ' is-selected' : ''}" data-status="${s.status}" data-hp="${isHighPowerDc(s)}"><span class="aa-dot"></span><span class="aa-kw">${kw}</span><i>kW</i></div>`;
}
