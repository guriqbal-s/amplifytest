'use client';

import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSnow, Moon, Mountain, Sun, Wind } from 'lucide-react';
import { useEffect, useState } from 'react';

interface Conditions {
  weather: { tempC: number; feelsC: number; code: number; label: string; precipMm: number; windKmh: number; isDay: boolean } | null;
  elevation: { stationM: number | null; fromM: number | null; climbM: number | null };
  attribution: string;
}

function WeatherIcon({ code, isDay }: { code: number; isDay: boolean }) {
  const p = { size: 15, 'aria-hidden': true } as const;
  if (code === 0 || code === 1) return isDay ? <Sun {...p} /> : <Moon {...p} />;
  if (code === 45 || code === 48) return <CloudFog {...p} />;
  if (code >= 51 && code <= 57) return <CloudDrizzle {...p} />;
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return <CloudRain {...p} />;
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return <CloudSnow {...p} />;
  if (code >= 95) return <CloudLightning {...p} />;
  return <Cloud {...p} />;
}

/** Weather now at the charger (Open-Meteo) + elevation and climb from you (Open-Elevation). */
export default function ConditionsPanel({ lat, lng, from }: { lat: number; lng: number; from: { lat: number; lng: number } | null }) {
  const [c, setC] = useState<Conditions | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    setC(null);
    setFailed(false);
    const qs = new URLSearchParams({ lat: lat.toFixed(5), lng: lng.toFixed(5) });
    if (from) {
      qs.set('fromLat', from.lat.toFixed(4));
      qs.set('fromLng', from.lng.toFixed(4));
    }
    fetch(`/api/conditions?${qs}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setC)
      .catch((e) => e?.name !== 'AbortError' && setFailed(true));
    return () => ctrl.abort();
  }, [lat, lng, from?.lat, from?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  if (failed) return null;
  const w = c?.weather;
  const e = c?.elevation;
  const climb = e?.climbM;

  return (
    <section aria-label="Conditions" className="space-y-2">
      <h3 className="label">Weather and elevation</h3>
      {!c ? (
        <div className="h-[52px] animate-pulse rounded-2xl border" />
      ) : (
        <div className="grid grid-cols-3 gap-2 text-[12px] leading-snug text-muted">
          <div className="rounded-2xl border px-3 py-2">
            <span className="flex items-center gap-1.5 text-fg">
              {w ? <WeatherIcon code={w.code} isDay={w.isDay} /> : null}
              <span className="text-[15px]">{w ? `${Math.round(w.tempC)}°` : '—'}</span>
            </span>
            <span className="block truncate" title={w ? `Feels like ${Math.round(w.feelsC)}°C` : undefined}>
              {w ? (w.precipMm > 0 ? `${w.label} · ${w.precipMm} mm` : w.label) : 'No weather'}
            </span>
          </div>
          <div className="rounded-2xl border px-3 py-2">
            <span className="flex items-center gap-1.5 text-fg">
              <Wind size={15} aria-hidden />
              <span className="text-[15px]">{w ? Math.round(w.windKmh) : '—'}</span>
            </span>
            <span className="block">km/h wind</span>
          </div>
          <div className="rounded-2xl border px-3 py-2" title={climb != null ? 'Elevation change from your location: climbing uses more battery.' : 'Height above sea level'}>
            <span className="flex items-center gap-1.5 text-fg">
              <Mountain size={15} aria-hidden />
              <span className="text-[15px]">{e?.stationM ?? '—'}</span>
            </span>
            <span className="block">
              {climb != null && Math.abs(climb) >= 20 ? (climb > 0 ? `m · ↑${climb} from you` : `m · ↓${-climb} from you`) : 'm elevation'}
            </span>
          </div>
        </div>
      )}
      {c && <p className="text-[11px] text-muted">{c.attribution} · Elevation: Open-Elevation / Open-Meteo</p>}
    </section>
  );
}
