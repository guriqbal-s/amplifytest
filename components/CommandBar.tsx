'use client';

import { Loader2, Search, X } from 'lucide-react';
import { memo, useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import type { EngineKind, GeoResult } from '@/lib/types';

interface Props {
  engine: EngineKind;
  /** Current map centre, read when a search runs (a ref, so panning doesn't re-render the bar). */
  near: RefObject<{ lat: number; lng: number }>;
  onPick: (r: { lat: number; lng: number; label: string }) => void;
  onNotice: (msg: string) => void;
  /** Account button (sign in / avatar); omitted when accounts are disabled. */
  account?: ReactNode;
}

function CommandBar({ engine, near, onPick, onNotice, account }: Props) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<GeoResult[] | null>(null); // null = nothing searched yet
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const picked = useRef(''); // the label a pick put in the box: not a new search
  const session = useRef<{ id: string; fresh: boolean }>({ id: '', fresh: true });

  useEffect(() => {
    if (q.trim().length < 2 || q === picked.current) {
      setResults(null);
      setBusy(false);
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      if (!session.current.id) session.current = { id: crypto.randomUUID(), fresh: true };
      const p = new URLSearchParams({
        q,
        lat: near.current.lat.toFixed(2),
        lon: near.current.lng.toFixed(2),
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
        setActive(0);
        setOpen(document.activeElement === input.current);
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
  }, [q, engine, near, onNotice]);

  async function pick(r: GeoResult) {
    setOpen(false);
    input.current?.blur(); // puts the phone keyboard away
    let { lat, lng } = r;
    if ((lat == null || lng == null) && r.placeId) {
      try {
        const res = await fetch(`/api/geocode?details=${encodeURIComponent(r.placeId)}&session=${session.current.id}`);
        if (!res.ok) throw new Error(String(res.status));
        ({ lat, lng } = (await res.json()) as { lat: number; lng: number });
      } catch {
        onNotice('Could not resolve that place.');
        return;
      }
    }
    session.current = { id: '', fresh: true }; // a pick ends the Google billing session
    if (lat == null || lng == null) return;
    picked.current = r.label;
    setQ(r.label);
    onPick({ lat, lng, label: r.label });
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      return;
    }
    if (!open || !results?.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length);
    } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void pick(results[active]);
    }
  }

  const showList = open && results !== null;

  return (
    <div className="relative w-full">
      <div className="glass-strong flex h-12 items-center gap-1 rounded-full pl-4 pr-1 transition-colors focus-within:border-fg/30">
        <Search size={17} className="shrink-0 text-muted" aria-hidden />
        <input
          ref={input}
          type="text"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          role="combobox"
          aria-expanded={showList}
          aria-controls="search-results"
          aria-activedescendant={showList && results.length ? `search-result-${active}` : undefined}
          value={q}
          onChange={(e) => {
            picked.current = '';
            setQ(e.target.value);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={onKeyDown}
          placeholder="Search city or landmark"
          aria-label="Search location"
          className="h-full min-w-0 flex-1 bg-transparent px-2 text-[14px] outline-none placeholder:text-muted"
        />
        {busy && <Loader2 size={16} className="mx-3 shrink-0 animate-spin text-muted" aria-hidden />}
        {q && !busy && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setQ('');
              input.current?.focus();
            }}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-muted hover:text-fg"
          >
            <X size={16} />
          </button>
        )}
        {account}
      </div>

      {showList && (
        <ul
          id="search-results"
          role="listbox"
          aria-label="Places"
          className="glass-strong absolute inset-x-0 top-14 z-30 max-h-[min(20rem,45dvh)] overflow-auto overscroll-contain rounded-2xl p-1.5 animate-fade-in"
        >
          {results.length === 0 && <li className="px-3 py-3 text-[13px] text-muted">No places found. Try a nearby town.</li>}
          {results.map((r, i) => (
            <li
              key={`${r.label}-${i}`}
              id={`search-result-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(r)}
              className={`cursor-pointer rounded-xl px-3 py-2.5 ${i === active ? 'bg-fg/5' : ''}`}
            >
              <span className="block truncate text-[14px]">{r.label}</span>
              {r.sublabel && <span className="block truncate text-[12px] text-muted">{r.sublabel}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default memo(CommandBar);
