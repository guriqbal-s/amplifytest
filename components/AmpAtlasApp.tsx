'use client';

import { ChevronUp, ListFilter, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useUser } from '@/lib/auth/browser';
import { useBookmarks, useTheme } from '@/lib/hooks';
import AccountButton from './auth/AccountButton';
import type { EngineKind, FilterKey, Station, StationsMeta } from '@/lib/types';
import CommandBar from './CommandBar';
import FilterStrip from './FilterStrip';
import MapEngine, { type FallbackReason } from './map/MapEngine';
import type { FlyTarget, LatLng, MapViewport } from './map/types';
import dynamic from 'next/dynamic';

// Loaded on first open: keeps the Cloudinary upload widget (~150 kB) and the drawer out of the first load.
const StationDrawer = dynamic(() => import('./StationDrawer'), { ssr: false });
const preloadDrawer = () => void import('./StationDrawer');
import StationList from './StationList';

const INITIAL = { lat: 28.6139, lng: 77.209, zoom: 11 }; // New Delhi

/*
 * URL state: `?s=<stationId>&at=<lat>,<lng>,<zoom>`.
 * Opening a station pushes a history entry (so the phone's Back button closes it),
 * panning updates `at` in place, and every open station is a shareable link.
 */
type View = { lat: number; lng: number; zoom: number };
function readUrl(): { s: string | null; at: View | null } {
  if (typeof window === 'undefined') return { s: null, at: null };
  const q = new URLSearchParams(window.location.search);
  const id = q.get('s');
  const [lat, lng, zoom] = (q.get('at') ?? '').split(',').map(Number);
  const at = [lat, lng, zoom].every(Number.isFinite) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng, zoom: Math.min(19, Math.max(3, zoom)) } : null;
  return { s: id && /^[\w:.-]{1,64}$/.test(id) ? id : null, at };
}
function urlFor(stationId: string | null, v: View): string {
  const q = new URLSearchParams();
  if (stationId) q.set('s', stationId);
  q.set('at', `${v.lat.toFixed(5)},${v.lng.toFixed(5)},${Math.round(v.zoom)}`);
  return `/?${q.toString().replace(/%2C/g, ',')}`;
}
const BASE_TITLE = 'AmpAtlas — EV charger locator';

export interface Notice {
  text: string;
  action?: { label: string; run: () => void };
}
const MIN_FETCH_ZOOM = 8;

const FALLBACK_COPY: Record<FallbackReason, string> = {
  no_key: 'No Google Maps key set — staying on Leaflet Free.',
  google_cap: 'Google free-tier guard reached for this month — switched to Leaflet Free.',
  error: 'Google Maps unavailable — switched to Leaflet Free.',
};

export default function AmpAtlasApp() {
  const [theme, toggleTheme] = useTheme();
  const auth = useUser();
  const bookmarks = useBookmarks(auth.user?.id ?? null, auth.ready);

  const [engine, setEngine] = useState<EngineKind>('leaflet');
  const [filter, setFilter] = useState<FilterKey>('all');
  const [stations, setStations] = useState<Station[]>([]);
  const [meta, setMeta] = useState<StationsMeta | null>(null);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Station | null>(null);
  const [userLoc, setUserLoc] = useState<LatLng | null>(null);
  const [locating, setLocating] = useState(false);
  const [flyTo, setFlyTo] = useState<FlyTarget | null>(null);
  const [viewport, setViewport] = useState<MapViewport | null>(null);
  const [tab, setTab] = useState<'nearby' | 'saved'>('nearby');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [refresh, setRefresh] = useState(0);

  // Start where the URL says (shared link / reload); the map is client-only, so no hydration mismatch.
  const [initialView] = useState<View>(() => readUrl().at ?? INITIAL);
  const lastView = useRef<View>(initialView);
  const pendingSelect = useRef<string | null>(readUrl().s);
  const flyNonce = useRef(0);

  const fly = useCallback((lat: number, lng: number, zoom?: number) => {
    setFlyTo({ lat, lng, zoom, nonce: ++flyNonce.current });
  }, []);

  const say = useCallback((text: string, action?: Notice['action']) => setNotice({ text, action }), []);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), notice.action ? 6000 : 3800);
    return () => clearTimeout(t);
  }, [notice]);

  const urlTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const onViewportChange = useCallback((v: MapViewport) => {
    lastView.current = { lat: v.center.lat, lng: v.center.lng, zoom: v.zoom };
    setViewport(v);
    clearTimeout(urlTimer.current);
    urlTimer.current = setTimeout(() => {
      const id = new URLSearchParams(window.location.search).get('s');
      window.history.replaceState(window.history.state, '', urlFor(id, lastView.current));
    }, 400);
  }, []);

  // Fetch stations for the viewport (debounced; server caches by snapped bbox).
  useEffect(() => {
    if (!viewport) return;
    if (viewport.zoom < MIN_FETCH_ZOOM) {
      setStations([]);
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      const ref = userLoc ?? viewport.center;
      const qs = new URLSearchParams({
        bbox: [viewport.west, viewport.south, viewport.east, viewport.north].map((n) => n.toFixed(4)).join(','),
        filter,
        lat: ref.lat.toFixed(3),
        lng: ref.lng.toFixed(3),
      });
      setLoading(true);
      try {
        const res = await fetch(`/api/stations?${qs}`, { signal: ctrl.signal });
        if (!res.ok) throw new Error(String(res.status));
        const json = (await res.json()) as { stations: Station[]; meta: StationsMeta };
        setStations(json.stations);
        setMeta(json.meta);
      } catch (e) {
        if ((e as Error).name !== 'AbortError') say('Could not load chargers — retrying on next move.');
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 380);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [viewport, filter, userLoc, refresh, say]);

  // Keep the open drawer in sync with fresh data; honour a pending "open this bookmark".
  useEffect(() => {
    setSelected((prev) => (prev ? stations.find((s) => s.id === prev.id) ?? prev : prev));
    if (pendingSelect.current) {
      const hit = stations.find((s) => s.id === pendingSelect.current);
      if (hit) {
        setSelected(hit);
        pendingSelect.current = null;
        // Opened from a link / Back button: bring it into view (no history push).
        fly(hit.lat, hit.lng, Math.max(lastView.current.zoom, 14));
      }
    }
  }, [stations, fly]);

  const select = useCallback(
    (s: Station, opts: { fromHistory?: boolean } = {}) => {
      setSelected(s);
      setSheetOpen(false);
      fly(s.lat, s.lng, Math.max(lastView.current.zoom, 14));
      if (!opts.fromHistory && new URLSearchParams(window.location.search).get('s') !== s.id) {
        const v = { lat: s.lat, lng: s.lng, zoom: Math.max(lastView.current.zoom, 14) };
        window.history.pushState({ aa: 'station', id: s.id }, '', urlFor(s.id, v));
      }
    },
    [fly],
  );

  /** Close the drawer. If we opened it (history entry), go Back so the stack stays tidy. */
  const closeStation = useCallback(() => {
    setSelected(null);
    if (window.history.state?.aa === 'station') window.history.back();
    else window.history.replaceState(null, '', urlFor(null, lastView.current));
  }, []);

  // Browser Back/Forward: sync the open station with the URL.
  const stationsRef = useRef<Station[]>([]);
  stationsRef.current = stations;
  useEffect(() => {
    const onPop = () => {
      const { s: id } = readUrl();
      if (!id) return setSelected(null);
      const hit = stationsRef.current.find((x) => x.id === id);
      if (hit) select(hit, { fromHistory: true });
      else pendingSelect.current = id;
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [select]);

  // Tab title follows the open station.
  useEffect(() => {
    document.title = selected ? `${selected.name} — AmpAtlas` : BASE_TITLE;
  }, [selected]);

  // Warm the drawer chunk on the first sign of intent (touch, pointer move, key), so the first tap
  // opens instantly without the chunk competing with initial page load.
  useEffect(() => {
    const go = () => {
      preloadDrawer();
      window.removeEventListener('pointerdown', go);
      window.removeEventListener('pointermove', go);
      window.removeEventListener('keydown', go);
    };
    window.addEventListener('pointerdown', go, { passive: true });
    window.addEventListener('pointermove', go, { passive: true });
    window.addEventListener('keydown', go);
    return go;
  }, []);

  const selectById = useCallback(
    (id: string | null) => {
      if (!id) return closeStation();
      const s = stations.find((x) => x.id === id);
      if (s) select(s);
    },
    [stations, select, closeStation],
  );

  function locate() {
    if (!('geolocation' in navigator)) return say('Geolocation is not supported on this device.');
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const loc = { lat: p.coords.latitude, lng: p.coords.longitude };
        setUserLoc(loc);
        fly(loc.lat, loc.lng, 13);
        setLocating(false);
      },
      () => {
        setLocating(false);
        say('Location unavailable — check browser permission.');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  }

  const onFallback = useCallback((reason: FallbackReason) => {
    setEngine('leaflet');
    setNotice({ text: FALLBACK_COPY[reason] });
  }, []);

  const savedItems = bookmarks.items;
  const shown = useMemo(() => stations.slice(0, 150), [stations]);
  const tooFar = viewport !== null && viewport.zoom < MIN_FETCH_ZOOM;
  const demo = meta?.sources.includes('demo');

  const listBody = (
    <>
      <div className="flex items-center justify-between px-4 pb-2 pt-4">
        <div role="tablist" className="flex gap-1">
          {(['nearby', 'saved'] as const).map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`mono rounded-full px-2.5 py-1 text-[11px] uppercase tracking-wider ${
                tab === t ? 'bg-fg text-bg' : 'text-muted hover:text-fg'
              }`}
            >
              {t === 'nearby' ? `Nearby ${stations.length || ''}` : `Saved ${savedItems.length || ''}`}
            </button>
          ))}
        </div>
        {loading && <span className="label animate-pulse">syncing</span>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === 'nearby' ? (
          <StationList
            stations={shown}
            selectedId={selected?.id ?? null}
            onSelect={select}
            loading={(loading || meta === null) && !tooFar}
            empty={tooFar ? 'Zoom in to load chargers.' : 'No chargers match this view.'}
          />
        ) : savedItems.length === 0 ? (
          <p className="px-4 py-8 text-center text-[13px] text-muted">Bookmark a station to keep it here.</p>
        ) : (
          <ul className="divide-y divide-hair">
            {savedItems.map((b) => (
              <li key={b.id}>
                <button
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-fg/5"
                  onClick={() => {
                    pendingSelect.current = b.id;
                    setTab('nearby');
                    setSheetOpen(false);
                    fly(b.lat, b.lng, 15);
                  }}
                >
                  <span className="truncate text-[13px]">{b.name}</span>
                  <span className="mono text-[12px]">{b.maxKw} kW</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="mono border-t px-4 py-2 text-[9px] leading-relaxed text-muted">
        {demo ? 'Demo data — add OCM_API_KEY or a database. ' : ''}
        {meta?.attribution}
      </p>
    </>
  );

  return (
    <main className="fixed inset-0">
      {/* `isolate` contains Leaflet's internal z-indexes (400–1000) so the UI layers (z-10…50) stay on top. */}
      <div className="absolute inset-0 isolate">
        <MapEngine
          engine={engine}
          onFallback={onFallback}
          stations={shown}
          selectedId={selected?.id ?? null}
          onSelect={selectById}
          onViewportChange={onViewportChange}
          flyTo={flyTo}
          userLocation={userLoc}
          theme={theme}
          initial={initialView}
        />
      </div>

      {/* Floating command bar + filter strip */}
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 z-20 space-y-2 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] md:left-[360px] md:inset-x-auto md:right-0 ${
          selected ? 'md:pr-[424px]' : ''
        } transition-[padding] duration-200`}
      >
        <div className="pointer-events-auto mx-auto max-w-2xl space-y-2">
          <CommandBar
            engine={engine}
            onEngine={setEngine}
            theme={theme}
            onToggleTheme={toggleTheme}
            onLocate={locate}
            locating={locating}
            mapCenter={viewport?.center ?? INITIAL}
            onPick={(r) => fly(r.lat, r.lng, 13)}
            onNotice={say}
            account={auth.enabled ? <AccountButton user={auth.user} ready={auth.ready} /> : undefined}
          />
          <FilterStrip value={filter} onChange={setFilter} />
        </div>
      </div>

      {/* Desktop list panel */}
      <section className="glass-strong absolute bottom-3 left-3 top-3 z-10 hidden w-[340px] flex-col overflow-hidden rounded-3xl md:flex">
        <div className="flex items-center gap-2 px-4 pt-4">
          <span className="mono text-[13px] font-semibold tracking-tight">AMPATLAS</span>
          <span className="label">EV · IN</span>
        </div>
        {listBody}
      </section>

      {/* Mobile list handle + sheet */}
      {!selected && !sheetOpen && (
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className="glass-strong absolute inset-x-0 bottom-[max(1.5rem,env(safe-area-inset-bottom))] z-20 mx-auto flex h-11 w-fit items-center gap-2 rounded-full px-4 text-[13px] md:hidden"
        >
          <ListFilter size={14} />
          <span className="mono">{tooFar ? 'Zoom in for chargers' : `${stations.length} chargers`}</span>
          <ChevronUp size={14} className="text-muted" />
        </button>
      )}
      {sheetOpen && !selected && (
        <section className="glass-strong fixed inset-x-0 bottom-0 z-30 flex max-h-[62dvh] flex-col rounded-t-3xl pb-[env(safe-area-inset-bottom)] animate-sheet-up md:hidden">
          <button
            type="button"
            aria-label="Close list"
            onClick={() => setSheetOpen(false)}
            className="absolute right-3 top-3 btn-ghost !h-8 !w-8 !px-0"
          >
            <X size={15} />
          </button>
          {listBody}
        </section>
      )}

      {tooFar && (
        <div className="glass mono pointer-events-none absolute left-1/2 top-[8.25rem] z-10 -translate-x-1/2 rounded-full px-3 py-1.5 text-[11px] text-muted animate-fade-in md:left-[calc(50%+170px)]">
          Zoom in to load chargers
        </div>
      )}

      {selected && (
        <StationDrawer
          key={selected.id}
          station={selected}
          userLocation={userLoc}
          bookmarked={bookmarks.has(selected.id)}
          onToggleBookmark={() => {
            const b = { id: selected.id, name: selected.name, lat: selected.lat, lng: selected.lng, maxKw: selected.maxKw };
            const removing = bookmarks.has(b.id);
            bookmarks.toggle(b);
            navigator.vibrate?.(8);
            say(removing ? 'Bookmark removed.' : 'Saved to bookmarks.', removing ? { label: 'Undo', run: () => bookmarks.toggle(b) } : undefined);
          }}
          onClose={closeStation}
          shareUrl={`${typeof window === 'undefined' ? '' : window.location.origin}${urlFor(selected.id, { lat: selected.lat, lng: selected.lng, zoom: 15 })}`}
          onChanged={(patch) => {
            if (patch) setSelected((p) => (p ? { ...p, ...patch } : p));
            setRefresh((n) => n + 1);
          }}
          onNotice={say}
        />
      )}

      {notice && (
        <div
          role="status"
          className="glass-strong mono absolute bottom-20 left-1/2 z-50 flex max-w-[90vw] -translate-x-1/2 items-center gap-3 rounded-full py-2 pl-4 pr-2 text-[12px] animate-fade-in md:bottom-6"
        >
          <span className={notice.action ? '' : 'pr-2'}>{notice.text}</span>
          {notice.action && (
            <button
              type="button"
              onClick={() => {
                notice.action?.run();
                setNotice(null);
              }}
              className="rounded-full bg-fg px-3 py-1 text-[12px] font-semibold text-bg"
            >
              {notice.action.label}
            </button>
          )}
        </div>
      )}
    </main>
  );
}
