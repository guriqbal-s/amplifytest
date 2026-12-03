'use client';

import { ChevronUp, ListFilter } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useUser } from '@/lib/auth/browser';
import { areaKey, contains, findCovering, forgetAll, inView, paddedArea, remember, type AreaData } from '@/lib/areaCache';
import { useBookmarks, useTheme } from '@/lib/hooks';
import AccountButton from './auth/AccountButton';
import type { Bounds, EngineKind, FilterKey, Station, StationsMeta } from '@/lib/types';
import CommandBar from './CommandBar';
import FilterStrip from './FilterStrip';
import MobileListSheet from './MobileListSheet';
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

/**
 * Estimate the visible area from centre + zoom + window size (Web Mercator, 256 px tiles: the app
 * uses Leaflet's zoom scale everywhere), so stations can start loading before the map has loaded.
 */
function approxViewport(v: View, w: number, h: number): MapViewport {
  const scale = 256 * 2 ** v.zoom;
  const x = ((v.lng + 180) / 360) * scale;
  const sin = Math.sin((v.lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale;
  const lng = (px: number) => (px / scale) * 360 - 180;
  const lat = (py: number) => (Math.atan(Math.sinh(Math.PI - (2 * Math.PI * py) / scale)) * 180) / Math.PI;
  return { west: lng(x - w / 2), east: lng(x + w / 2), north: lat(y - h / 2), south: lat(y + h / 2), zoom: v.zoom, center: { lat: v.lat, lng: v.lng } };
}

export interface Notice {
  text: string;
  action?: { label: string; run: () => void };
}
const MIN_FETCH_ZOOM = 8;

const FALLBACK_COPY: Record<FallbackReason, string> = {
  no_key: 'No Google Maps key set — staying on the free map.',
  google_cap: 'Google free-tier guard reached for this month — switched to the free map.',
  error: 'Google Maps unavailable — switched to the free map.',
  no_webgl: 'Smooth map needs graphics acceleration on this device — using the free map.',
  vector_error: 'Smooth map could not load — switched to the free map.',
};

export default function AmpAtlasApp() {
  const [theme, toggleTheme] = useTheme();
  const auth = useUser();
  const bookmarks = useBookmarks(auth.user?.id ?? null, auth.ready);

  // Map engine: free (Leaflet) by default; "Smooth map" (vector) is remembered per device once chosen.
  const [engine, setEngineState] = useState<EngineKind>('leaflet');
  useEffect(() => {
    try {
      if (localStorage.getItem('ampatlas:engine') === 'vector') setEngineState('vector');
    } catch {}
  }, []);
  const setEngine = useCallback((e: EngineKind) => {
    setEngineState(e);
    try {
      if (e === 'google') return; // Google is gated per session, never remembered
      localStorage.setItem('ampatlas:engine', e);
    } catch {}
  }, []);
  const [filter, setFilter] = useState<FilterKey>('all');
  // Stations for the padded area around the view (what the map draws); the list derives "in view" from it.
  const [areaStations, setAreaStations] = useState<Station[]>([]);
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
  // Where a (re)created map starts: the URL view at first, then wherever you were when switching map type.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const mapStart = useMemo(() => ({ ...lastView.current }), [engine]);
  const pendingSelect = useRef<string | null>(readUrl().s);
  const flyNonce = useRef(0);

  // Kick off station loading immediately from an estimated view; the map's real report replaces it.
  useEffect(() => {
    setViewport((v) => v ?? approxViewport(initialView, window.innerWidth, window.innerHeight));
  }, [initialView]);

  const fly = useCallback((lat: number, lng: number, zoom?: number, offset?: [number, number]) => {
    setFlyTo({ lat, lng, zoom, offset, nonce: ++flyNonce.current });
  }, []);

  /** Where an opened station should land: centred in the map area the panels leave visible. */
  const stationOffset = useCallback((): [number, number] => {
    if (window.innerWidth < 768) return [0, -(window.innerHeight * 0.62) / 2 + 30]; // above the half-height sheet
    return [(360 - 424) / 2, 0]; // between the list (left) and the station panel (right)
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

  // Load stations for a padded area around the view (see lib/areaCache). Small pans and returning to a
  // recent area need no request; otherwise a short debounce, keeping current pins/list on screen meanwhile.
  const areaRef = useRef<AreaData | null>(null);
  const lastRefresh = useRef(refresh);
  // The request in progress (if any): a new view inside its area just waits for it instead of restarting.
  const inflight = useRef<{ box: Bounds; filter: FilterKey; ctrl: AbortController } | null>(null);
  const fetchTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => {
      clearTimeout(fetchTimer.current);
      inflight.current?.ctrl.abort();
    },
    [],
  );
  useEffect(() => {
    if (!viewport) return;
    if (viewport.zoom < MIN_FETCH_ZOOM) {
      areaRef.current = null;
      clearTimeout(fetchTimer.current);
      inflight.current?.ctrl.abort();
      inflight.current = null;
      setAreaStations([]);
      return;
    }
    if (lastRefresh.current !== refresh) {
      lastRefresh.current = refresh;
      forgetAll(); // a report/photo changed live status: refetch
      areaRef.current = null;
      inflight.current?.ctrl.abort();
      inflight.current = null;
    }
    const view = { west: viewport.west, south: viewport.south, east: viewport.east, north: viewport.north };
    const cur = areaRef.current;
    if (cur && cur.filter === filter && contains(cur.box, view) && !cur.meta.truncated) return; // already have it
    const cached = findCovering(view, filter);
    if (cached) {
      areaRef.current = cached;
      setAreaStations(cached.stations);
      setMeta(cached.meta);
      return;
    }
    const fl = inflight.current;
    if (fl && fl.filter === filter && contains(fl.box, view)) return; // already on its way
    const box = paddedArea(view);
    clearTimeout(fetchTimer.current);
    fetchTimer.current = setTimeout(async () => {
      inflight.current?.ctrl.abort(); // a different area is needed now
      const ctrl = new AbortController();
      inflight.current = { box, filter, ctrl };
      const c = { lat: (box.north + box.south) / 2, lng: (box.east + box.west) / 2 };
      const qs = new URLSearchParams({
        bbox: [box.west, box.south, box.east, box.north].join(','),
        filter,
        lat: c.lat.toFixed(3),
        lng: c.lng.toFixed(3),
      });
      setLoading(true);
      try {
        const res = await fetch(`/api/stations?${qs}`, { signal: ctrl.signal });
        if (!res.ok) throw new Error(String(res.status));
        const json = (await res.json()) as { stations: Station[]; meta: StationsMeta };
        const entry: AreaData = { key: areaKey(box, filter), box, filter, stations: json.stations, meta: json.meta, at: Date.now() };
        remember(entry);
        areaRef.current = entry;
        setAreaStations(json.stations);
        setMeta(json.meta);
      } catch (e) {
        if ((e as Error).name !== 'AbortError') say('Could not load chargers — retrying on next move.');
      } finally {
        if (inflight.current?.ctrl === ctrl) inflight.current = null;
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 150);
  }, [viewport, filter, refresh, say]);

  // The list: stations inside the view, nearest first (to you if located, else to the map centre).
  const stations = useMemo(() => {
    if (!viewport || viewport.zoom < MIN_FETCH_ZOOM) return [];
    const view = { west: viewport.west, south: viewport.south, east: viewport.east, north: viewport.north };
    return inView(areaStations, view, userLoc ?? viewport.center);
  }, [areaStations, viewport, userLoc]);

  // Keep the open drawer in sync with fresh data; honour a pending "open this bookmark".
  useEffect(() => {
    setSelected((prev) => (prev ? areaStations.find((s) => s.id === prev.id) ?? prev : prev));
    if (pendingSelect.current) {
      const hit = areaStations.find((s) => s.id === pendingSelect.current);
      if (hit) {
        setSelected(hit);
        pendingSelect.current = null;
        // Opened from a link / Back button: bring it into view (no history push).
        fly(hit.lat, hit.lng, Math.max(lastView.current.zoom, 14), stationOffset());
      }
    }
  }, [areaStations, fly, stationOffset]);

  const select = useCallback(
    (s: Station, opts: { fromHistory?: boolean } = {}) => {
      setSelected(s);
      setSheetOpen(false);
      fly(s.lat, s.lng, Math.max(lastView.current.zoom, 14), stationOffset());
      if (!opts.fromHistory && new URLSearchParams(window.location.search).get('s') !== s.id) {
        const v = { lat: s.lat, lng: s.lng, zoom: Math.max(lastView.current.zoom, 14) };
        window.history.pushState({ aa: 'station', id: s.id }, '', urlFor(s.id, v));
      }
    },
    [fly, stationOffset],
  );

  /** Close the drawer. If we opened it (history entry), go Back so the stack stays tidy. */
  const closeStation = useCallback(() => {
    setSelected(null);
    if (window.history.state?.aa === 'station') window.history.back();
    else window.history.replaceState(null, '', urlFor(null, lastView.current));
  }, []);

  // Browser Back/Forward: sync the open station with the URL.
  const stationsRef = useRef<Station[]>([]);
  stationsRef.current = areaStations;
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

  // Home-screen shortcut "Saved stations" opens /?tab=saved.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('tab') === 'saved') setTab('saved');
  }, []);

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
      const s = areaStations.find((x) => x.id === id);
      if (s) select(s);
    },
    [areaStations, select, closeStation],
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
  }, [setEngine]);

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
          stations={areaStations /* whole padded area: pins are already there when you pan */}
          selectedId={selected?.id ?? null}
          onSelect={selectById}
          onViewportChange={onViewportChange}
          flyTo={flyTo}
          userLocation={userLoc}
          theme={theme}
          initial={mapStart}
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
      {sheetOpen && !selected && <MobileListSheet onClose={() => setSheetOpen(false)}>{listBody}</MobileListSheet>}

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
