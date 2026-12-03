'use client';

import { Crosshair, Loader2, Moon, Search, Sun, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { EngineKind, GeoResult } from '@/lib/types';
import type { Theme } from '@/lib/hooks';

interface Props {
  engine: EngineKind;
  onEngine: (e: EngineKind) => void;
  theme: Theme;
  onToggleTheme: () => void;
  onLocate: () => void;
  locating: boolean;
  mapCenter: { lat: number; lng: number };
  onPick: (r: { lat: number; lng: number; label: string }) => void;
  onNotice: (msg: string) => void;
  /** Account button (sign in / avatar); omitted when accounts are disabled. */
  account?: ReactNode;
}

export default function CommandBar({
  engine,
  onEngine,
  theme,
  onToggleTheme,
  onLocate,
  locating,
  mapCenter,
  onPick,
  onNotice,
  account,
}: Props) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<GeoResult[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const session = useRef<{ id: string; fresh: boolean }>({ id: '', fresh: true });
  const centerRef = useRef(mapCenter);
  centerRef.current = mapCenter;

  useEffect(() => {
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      if (!session.current.id) session.current = { id: crypto.randomUUID(), fresh: true };
      const p = new URLSearchParams({
        q,
        lat: centerRef.current.lat.toFixed(2),
        lon: centerRef.current.lng.toFixed(2),
        session: session.current.id,
      });
      if (engine === 'google') {
        p.set('provider', 'google');
        if (session.current.fresh) p.set('new', '1');
      }
      setBusy(true);
      try {
        const res = await fetch(`/api/geocode?${p}`, { signal: ctrl.signal });
        const json = (await res.json()) as { results: GeoResult[]; provider: string; fellBack?: string };
        if (engine === 'google' && json.provider === 'google') session.current.fresh = false;
        if (json.fellBack === 'google_cap') onNotice('Google quota guard reached — using free search.');
        setResults(json.results ?? []);
        setOpen(true);
      } catch {
        /* aborted or offline */
      } finally {
        if (!ctrl.signal.aborted) setBusy(false);
      }
    }, 260);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, engine]);

  async function pick(r: GeoResult) {
    setOpen(false);
    let { lat, lng } = r;
    if ((lat == null || lng == null) && r.placeId) {
      const res = await fetch(`/api/geocode?details=${encodeURIComponent(r.placeId)}&session=${session.current.id}`);
      if (!res.ok) {
        onNotice('Could not resolve that place.');
        return;
      }
      const d = (await res.json()) as { lat: number; lng: number };
      lat = d.lat;
      lng = d.lng;
    }
    session.current = { id: '', fresh: true }; // a pick ends the Google billing session
    if (lat == null || lng == null) return;
    setQ(r.label);
    onPick({ lat, lng, label: r.label });
  }

  const seg = (k: EngineKind, label: string, short: string) => (
    <button
      type="button"
      onClick={() => onEngine(k)}
      aria-pressed={engine === k}
      className={`h-7 rounded-full px-2.5 text-[11px] transition-colors ${
        engine === k ? 'bg-fg text-bg' : 'text-muted hover:text-fg'
      }`}
    >
      <span className="hidden sm:inline">{label}</span>
      <span className="sm:hidden">{short}</span>
    </button>
  );

  return (
    <div className="relative w-full">
      <div className="glass flex h-12 items-center gap-1.5 rounded-full pl-4 pr-1.5">
        <Search size={16} className="shrink-0 text-muted" aria-hidden />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => results.length && setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          placeholder="Search city, landmark or highway"
          aria-label="Search location"
          className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-muted"
        />
        {busy && <Loader2 size={14} className="animate-spin text-muted" aria-hidden />}
        {q && !busy && (
          <button type="button" aria-label="Clear" onClick={() => setQ('')} className="p-1 text-muted hover:text-fg">
            <X size={14} />
          </button>
        )}
        <button type="button" onClick={onLocate} aria-label="Locate me" className="btn-ghost !h-9 !w-9 !px-0">
          {locating ? <Loader2 size={16} className="animate-spin" /> : <Crosshair size={16} />}
        </button>
        <div role="group" aria-label="Map engine" className="flex items-center rounded-full border p-0.5">
          {seg('leaflet', 'Free map', 'Free')}
          {seg('vector', 'Smooth map', 'Smooth')}
          {seg('google', 'Google Maps', 'G')}
        </div>
        <button type="button" onClick={onToggleTheme} aria-label="Toggle theme" className="btn-ghost !h-9 !w-9 !px-0">
          {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>
        {account}
      </div>

      {open && results.length > 0 && (
        <ul className="glass-strong absolute inset-x-0 top-14 z-30 max-h-72 overflow-auto rounded-2xl p-1.5 animate-fade-in">
          {results.map((r, i) => (
            <li key={`${r.label}-${i}`}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(r)}
                className="flex w-full flex-col rounded-xl px-3 py-2 text-left hover:bg-fg/5"
              >
                <span className="text-[13px]">{r.label}</span>
                {r.sublabel && <span className="truncate text-[11px] text-muted">{r.sublabel}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
