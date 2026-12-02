'use client';

import { BedDouble, Coffee, Fuel, Landmark, Pill, ShoppingBag, Toilet, Utensils, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { AMENITY_LABEL, AMENITY_ORDER, type Amenity, type AmenityCategory } from '@/lib/amenities';

const ICON: Record<AmenityCategory, LucideIcon> = {
  food: Utensils,
  cafe: Coffee,
  restroom: Toilet,
  shop: ShoppingBag,
  pharmacy: Pill,
  atm: Landmark,
  lodging: BedDouble,
  fuel: Fuel,
};

const fmtDist = (m: number) => (m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`);

export default function AmenitiesPanel({ lat, lng }: { lat: number; lng: number }) {
  const [radius, setRadius] = useState(400);
  const [items, setItems] = useState<Amenity[] | null>(null);
  const [error, setError] = useState(false);
  const [active, setActive] = useState<AmenityCategory | 'all'>('all');
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    setItems(null);
    setError(false);
    setActive('all');
    setShowAll(false);
    const ctrl = new AbortController();
    fetch(`/api/amenities?lat=${lat}&lng=${lng}&r=${radius}`, { signal: ctrl.signal })
      .then(async (r) => {
        const j = (await r.json()) as { amenities: Amenity[] };
        if (!r.ok) throw new Error();
        setItems(j.amenities);
      })
      .catch((e) => {
        if (e?.name !== 'AbortError') setError(true);
      });
    return () => ctrl.abort();
  }, [lat, lng, radius]);

  const counts = useMemo(() => {
    const c: Partial<Record<AmenityCategory, number>> = {};
    for (const a of items ?? []) c[a.category] = (c[a.category] ?? 0) + 1;
    return c;
  }, [items]);

  const visible = (items ?? []).filter((a) => active === 'all' || a.category === active);
  const rows = showAll ? visible : visible.slice(0, 5);

  return (
    <section aria-label="Nearby amenities" className="space-y-2">
      <div className="flex items-baseline justify-between">
        <h3 className="label">Nearby while you charge</h3>
        <div role="group" aria-label="Search radius" className="mono flex gap-2 text-[10px]">
          {[400, 800].map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRadius(r)}
              aria-pressed={radius === r}
              className={radius === r ? 'text-fg underline underline-offset-4' : 'text-muted hover:text-fg'}
            >
              {r} m
            </button>
          ))}
        </div>
      </div>

      {error && <p className="text-[12px] text-muted">Nearby places are unavailable right now.</p>}
      {!error && items === null && (
        <div className="space-y-2" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-8 animate-pulse rounded-lg bg-fg/5" />
          ))}
        </div>
      )}
      {items && items.length === 0 && (
        <p className="text-[12px] text-muted">Nothing mapped within {radius} m. Try 800 m.</p>
      )}

      {items && items.length > 0 && (
        <>
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
            <Chip on={active === 'all'} onClick={() => (setActive('all'), setShowAll(false))}>
              All <b className="font-normal text-muted">{items.length}</b>
            </Chip>
            {AMENITY_ORDER.filter((c) => counts[c]).map((c) => {
              const Icon = ICON[c];
              return (
                <Chip key={c} on={active === c} onClick={() => (setActive(c), setShowAll(false))}>
                  <Icon size={12} aria-hidden /> {AMENITY_LABEL[c]} <b className="font-normal text-muted">{counts[c]}</b>
                </Chip>
              );
            })}
          </div>
          <ul className="divide-y divide-hair">
            {rows.map((a) => {
              const Icon = ICON[a.category];
              return (
                <li key={a.id}>
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${a.lat},${a.lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-3 py-2 hover:opacity-70"
                  >
                    <Icon size={14} className="shrink-0 text-muted" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px]">{a.name}</span>
                      {a.hours && <span className="mono block truncate text-[10px] text-muted">{a.hours}</span>}
                    </span>
                    <span className="mono shrink-0 text-right text-[11px] text-muted">
                      {fmtDist(a.distanceM)}
                      <span className="block text-[10px]">{a.walkMin} min walk</span>
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
          {visible.length > 5 && (
            <button type="button" onClick={() => setShowAll((v) => !v)} className="mono text-[11px] text-muted hover:text-fg">
              {showAll ? 'Show less' : `Show ${visible.length - 5} more`}
            </button>
          )}
          <p className="mono text-[9px] text-muted">Places © OpenStreetMap contributors · coverage varies</p>
        </>
      )}
    </section>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`mono inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[10px] transition-colors ${
        on ? 'border-fg bg-fg text-bg [&_b]:!text-bg/60' : 'text-muted hover:text-fg'
      }`}
    >
      {children}
    </button>
  );
}
