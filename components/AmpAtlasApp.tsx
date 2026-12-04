'use client';

import { ChevronUp, List } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { inView } from '@/lib/areaCache';
import { useUser } from '@/lib/auth/browser';
import { boundsAround } from '@/lib/geo';
import { useBookmarks, useMediaQuery, useTheme, type Bookmark } from '@/lib/hooks';
import type { EngineKind, FilterKey, Station } from '@/lib/types';
import { readUrl, urlFor, type View } from '@/lib/urlState';
import { MIN_FETCH_ZOOM, useStations } from '@/lib/useStations';
import AccountButton from './auth/AccountButton';
import CommandBar from './CommandBar';
import FilterStrip from './FilterStrip';
import MapControls from './MapControls';
import MobileListSheet from './MobileListSheet';
import StationPanel, { type PanelTab } from './StationPanel';
import MapEngine, { type FallbackReason } from './map/MapEngine';
import type { FlyTarget, LatLng, MapViewport } from './map/types';

// Loaded on first open: keeps the Cloudinary upload widget (~150 kB) and the drawer out of the first load.
const StationDrawer = dynamic(() => import('./StationDrawer'), { ssr: false });
const preloadDrawer = () => void import('./StationDrawer');

const INITIAL: View = { lat: 28.6139, lng: 77.209, zoom: 11 }; // New Delhi
const BASE_TITLE = 'AmpAtlas — EV charger locator';

/* Panel footprint on the map in px, gaps included. Keep in step with the classes in the JSX below. */
const LIST_W = 364;
const DRAWER_W = 424;

interface Notice {
  text: string;
  action?: { label: string; run: () => void };
}

const FALLBACK_COPY: Record<FallbackReason, string> = {
  no_key: 'No Google Maps key set — staying on the free map.',
  google_cap: 'Google free-tier guard reached for this month — switched to the free map.',
  error: 'Google Maps unavailable — switched to the free map.',
  no_webgl: 'Smooth map needs graphics acceleration on this device — using the free map.',
  vector_error: 'Smooth map could not load — switched to the free map.',
};

/** Where an opened station should land: centred in the map area the panels leave visible. */
function stationOffset(): [number, number] {
  if (window.innerWidth < 768) return [0, -(window.innerHeight * 0.62) / 2 + 30]; // above the half-height sheet
  if (window.innerWidth < 1280) return [-DRAWER_W / 2, 0]; // the list makes room for the station panel
  return [(LIST_W - DRAWER_W) / 2, 0];
}

export default function AmpAtlasApp() {
  const [theme, toggleThemeState] = useTheme();
  const auth = useUser();
  const bookmarks = useBookmarks(auth.user?.id ?? null, auth.ready);
  const wide = useMediaQuery('(min-width: 768px)');

  const [engine, setEngineState] = useState<EngineKind>('leaflet');
  const [filter, setFilter] = useState<FilterKey>('all');
  const [selected, setSelected] = useState<Station | null>(null);
  const [userLoc, setUserLoc] = useState<LatLng | null>(null);
  const [locating, setLocating] = useState(false);
  const [flyTo, setFlyTo] = useState<FlyTarget | null>(null);
  const [viewport, setViewport] = useState<MapViewport | null>(null);
  const [tab, setTab] = useState<PanelTab>('nearby');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  // Stations for the padded area around the view (what the map draws); the list derives "in view" from it.
  const { stations: areaStations, meta, loading, failed, reload } = useStations(viewport, filter);

  // Start where the URL says (shared link / reload); the map is client-only, so no hydration mismatch.
  const [initialView] = useState<View>(() => readUrl().at ?? INITIAL);
  const lastView = useRef<View>(initialView);
  // Where a (re)created map starts: the URL view at first, then wherever you were. Google's map is
  // also recreated on a theme change.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const mapStart = useMemo(() => ({ ...lastView.current }), [engine, theme]);
  const pendingSelect = useRef<string | null>(readUrl().s);
  const flyNonce = useRef(0);

  // Kick off station loading immediately from an estimated view; the map's real report replaces it.
  useEffect(() => {
    const { lat, lng, zoom } = initialView;
    setViewport((v) => v ?? { ...boundsAround(lat, lng, zoom, window.innerWidth, window.innerHeight), zoom, center: { lat, lng } });
  }, [initialView]);

  const say = useCallback((text: string, action?: Notice['action']) => setNotice({ text, action }), []);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), notice.action ? 6000 : 3800);
    return () => clearTimeout(t);
  }, [notice]);

  /* ---------- Map ---------- */

  const fly = useCallback((lat: number, lng: number, zoom?: number, offset?: [number, number]) => {
    setFlyTo({ lat, lng, zoom, offset, nonce: ++flyNonce.current });
  }, []);

  // "Smooth map" (vector) is remembered per device once chosen. Google is gated per session, never remembered.
  useEffect(() => {
    try {
      if (localStorage.getItem('ampatlas:engine') === 'vector') setEngineState('vector');
    } catch {}
  }, []);
  const setEngine = useCallback((e: EngineKind) => {
    setFlyTo(null); // the new map starts where you are; don't replay the last flight on it
    setEngineState(e);
    try {
      if (e !== 'google') localStorage.setItem('ampatlas:engine', e);
    } catch {}
  }, []);
  const toggleTheme = useCallback(() => {
    setFlyTo(null);
    toggleThemeState();
  }, [toggleThemeState]);

  const onFallback = useCallback(
    (reason: FallbackReason) => {
      setEngine('leaflet');
      say(FALLBACK_COPY[reason]);
    },
    [setEngine, say],
  );

  const urlTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(urlTimer.current), []);
  const onViewportChange = useCallback((v: MapViewport) => {
    lastView.current = { lat: v.center.lat, lng: v.center.lng, zoom: v.zoom };
    setViewport(v);
    clearTimeout(urlTimer.current);
    urlTimer.current = setTimeout(() => {
      window.history.replaceState(window.history.state, '', urlFor(readUrl().s, lastView.current));
    }, 400);
  }, []);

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

  /* ---------- Open station ---------- */

  const select = useCallback(
    (s: Station, opts: { fromHistory?: boolean } = {}) => {
      const zoom = Math.max(lastView.current.zoom, 14);
      setSelected(s);
      setSheetOpen(false);
      fly(s.lat, s.lng, zoom, stationOffset());
      const open = readUrl().s;
      if (opts.fromHistory || open === s.id) return;
      const url = urlFor(s.id, { lat: s.lat, lng: s.lng, zoom });
      // Going from one station to the next reuses the entry, so closing returns to the map in one step.
      if (open) window.history.replaceState(window.history.state, '', url);
      else window.history.pushState({ aa: 'station' }, '', url);
    },
    [fly],
  );
  const selectFromList = useCallback((s: Station) => select(s), [select]);

  /** Close the drawer. If we opened it (history entry), go Back so the stack stays tidy. */
  const closeStation = useCallback(() => {
    setSelected(null);
    if (!readUrl().s) return;
    if (window.history.state?.aa === 'station') window.history.back();
    else window.history.replaceState(null, '', urlFor(null, lastView.current));
  }, []);

  const stationsRef = useRef<Station[]>(areaStations);
  stationsRef.current = areaStations;

  const selectById = useCallback(
    (id: string | null) => {
      if (!id) return closeStation();
      const s = stationsRef.current.find((x) => x.id === id);
      if (s) select(s);
    },
    [select, closeStation],
  );

  // Keep the open drawer in sync with fresh data; honour a pending "open this one" (link, Back, bookmark).
  useEffect(() => {
    setSelected((prev) => (prev ? (areaStations.find((s) => s.id === prev.id) ?? prev) : prev));
    const hit = pendingSelect.current && areaStations.find((s) => s.id === pendingSelect.current);
    if (hit) {
      pendingSelect.current = null;
      select(hit);
    }
  }, [areaStations, select]);

  const openSaved = useCallback(
    (b: Bookmark) => {
      setTab('nearby');
      setSheetOpen(false);
      const here = stationsRef.current.find((s) => s.id === b.id);
      if (here) return select(here);
      pendingSelect.current = b.id;
      setFilter('all'); // the active filter may exclude it
      fly(b.lat, b.lng, 15);
    },
    [fly, select],
  );

  // Browser Back/Forward: sync the open station with the URL.
  useEffect(() => {
    const onPop = () => {
      const { s: id } = readUrl();
      if (!id) {
        setSelected(null);
        window.history.replaceState(window.history.state, '', urlFor(null, lastView.current)); // the map stayed put
        return;
      }
      const hit = stationsRef.current.find((x) => x.id === id);
      if (hit) select(hit, { fromHistory: true });
      else pendingSelect.current = id;
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [select]);

  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) closeStation();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, closeStation]);

  // Home-screen shortcut "Saved stations" opens /?tab=saved.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('tab') !== 'saved') return;
    setTab('saved');
    setSheetOpen(true); // phones: the list is a sheet
  }, []);

  // Tab title follows the open station.
  useEffect(() => {
    document.title = selected ? `${selected.name} — AmpAtlas` : BASE_TITLE;
  }, [selected]);

  // Warm the drawer chunk on the first sign of intent (touch, pointer move, key), so the first tap
  // opens instantly without the chunk competing with initial page load.
  useEffect(() => {
    const events = ['pointerdown', 'pointermove', 'keydown'] as const;
    const stop = () => events.forEach((e) => window.removeEventListener(e, go));
    const go = () => {
      stop();
      preloadDrawer();
    };
    events.forEach((e) => window.addEventListener(e, go, { passive: true }));
    return stop;
  }, []);

  /* ---------- Derived ---------- */

  const tooFar = viewport !== null && viewport.zoom < MIN_FETCH_ZOOM;
  // The list: stations inside the view, nearest first (to you if located, else to the map centre).
  const stations = useMemo(
    () => (!viewport || tooFar ? [] : inView(areaStations, viewport, userLoc ?? viewport.center)),
    [areaStations, viewport, tooFar, userLoc],
  );
  const listed = useDeferredValue(stations); // a long list never holds up the map

  const account = useMemo(
    () => (auth.enabled ? <AccountButton user={auth.user} ready={auth.ready} /> : undefined),
    [auth.enabled, auth.user, auth.ready],
  );
  const onPlace = useCallback((r: LatLng) => fly(r.lat, r.lng, 13), [fly]);

  const panel = (
    <StationPanel
      tab={tab}
      onTab={setTab}
      stations={listed}
      saved={bookmarks.items}
      selectedId={selected?.id ?? null}
      onSelect={selectFromList}
      onOpenSaved={openSaved}
      meta={meta}
      loading={loading}
      failed={failed}
      tooFar={tooFar}
    />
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

      {/* Search + filters, in whatever width the panels leave free */}
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 z-20 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] ${
          selected ? 'md:right-[412px] xl:left-[352px]' : 'md:left-[352px]'
        }`}
      >
        <div className="pointer-events-auto mx-auto max-w-3xl space-y-2">
          <CommandBar engine={engine} near={lastView} onPick={onPlace} onNotice={say} account={account} />
          <FilterStrip value={filter} onChange={setFilter} />
        </div>
      </div>

      <MapControls
        engine={engine}
        onEngine={setEngine}
        theme={theme}
        onToggleTheme={toggleTheme}
        onLocate={locate}
        locating={locating}
        located={userLoc !== null}
        className={`absolute bottom-[max(1.5rem,env(safe-area-inset-bottom))] z-10 md:bottom-32 [@media(max-height:500px)]:!bottom-6 ${
          selected ? 'right-[424px] max-md:hidden' : `right-3 ${sheetOpen ? 'max-md:hidden' : ''}`
        }`}
      />

      {/* Side panel: steps aside for the station panel until there is room for both */}
      {wide && (
        <section
          aria-label="Chargers list"
          className={`glass-strong absolute bottom-3 left-3 top-3 z-10 hidden w-[340px] flex-col overflow-hidden rounded-3xl ${
            selected ? 'xl:flex' : 'md:flex'
          }`}
        >
          <div className="flex items-center gap-2 px-4 pt-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/favicon.svg" alt="" width={26} height={26} />
            <span className="text-[16px] font-semibold tracking-tight">AmpAtlas</span>
          </div>
          {panel}
        </section>
      )}

      {/* Phone: list button + sheet */}
      {!selected && !sheetOpen && (
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className="glass-strong absolute inset-x-0 bottom-[max(1.5rem,env(safe-area-inset-bottom))] z-20 mx-auto flex h-12 w-fit items-center gap-2 rounded-full px-5 text-[14px] font-medium md:hidden"
        >
          <List size={17} aria-hidden />
          {tooFar ? 'Zoom in for chargers' : `${stations.length} ${stations.length === 1 ? 'charger' : 'chargers'}`}
          <ChevronUp size={16} className="text-muted" aria-hidden />
        </button>
      )}
      {!wide && sheetOpen && !selected && <MobileListSheet onClose={() => setSheetOpen(false)}>{panel}</MobileListSheet>}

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
            say(removing ? 'Removed from saved.' : 'Saved.', removing ? { label: 'Undo', run: () => bookmarks.toggle(b) } : undefined);
          }}
          onClose={closeStation}
          shareUrl={`${window.location.origin}${urlFor(selected.id, { lat: selected.lat, lng: selected.lng, zoom: 15 })}`}
          onChanged={(patch) => {
            if (patch) setSelected((p) => (p ? { ...p, ...patch } : p));
            reload();
          }}
          onNotice={say}
        />
      )}

      {notice && (
        <div
          role="status"
          className="glass-strong absolute inset-x-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-50 mx-auto flex w-fit items-center gap-3 rounded-2xl px-4 py-2.5 text-[13px] animate-fade-in md:bottom-6"
        >
          <span>{notice.text}</span>
          {notice.action && (
            <button
              type="button"
              onClick={() => {
                notice.action?.run();
                setNotice(null);
              }}
              className="-mr-2 rounded-full bg-fg px-3 py-1.5 font-medium text-bg"
            >
              {notice.action.label}
            </button>
          )}
        </div>
      )}
    </main>
  );
}
