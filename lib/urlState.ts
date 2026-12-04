/*
 * URL state: `?s=<stationId>&at=<lat>,<lng>,<zoom>`.
 * Opening a station pushes a history entry (so the phone's Back button closes it),
 * panning updates `at` in place, and every open station is a shareable link.
 */
export interface View {
  lat: number;
  lng: number;
  zoom: number;
}

export function readUrl(): { s: string | null; at: View | null } {
  if (typeof window === 'undefined') return { s: null, at: null };
  const q = new URLSearchParams(window.location.search);
  const id = q.get('s');
  const [lat, lng, zoom] = (q.get('at') ?? '').split(',').map(Number);
  const valid = [lat, lng, zoom].every(Number.isFinite) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  return {
    s: id && /^[\w:.-]{1,64}$/.test(id) ? id : null,
    at: valid ? { lat, lng, zoom: Math.min(19, Math.max(3, zoom)) } : null,
  };
}

export function urlFor(stationId: string | null, v: View): string {
  const q = new URLSearchParams();
  if (stationId) q.set('s', stationId);
  q.set('at', `${v.lat.toFixed(5)},${v.lng.toFixed(5)},${Math.round(v.zoom)}`);
  return `/?${q.toString().replace(/%2C/g, ',')}`;
}
