'use client';

import 'maplibre-gl/dist/maplibre-gl.css';
import * as maplibregl from 'maplibre-gl';
import type { ExpressionSpecification, GeoJSONSource, Map as MLMap, MapLayerMouseEvent } from 'maplibre-gl';
import { useEffect, useRef } from 'react';
import { formatKw } from '@/lib/format';
import type { Station } from '@/lib/types';
import { isHighPowerDc } from './pins';
import type { MapAdapterProps } from './types';

/*
 * Vector map (MapLibre GL + Stadia vector tiles). Pins and clusters are GPU layers, not DOM nodes,
 * so pan/zoom stays fluid with hundreds of chargers. Same MapAdapterProps contract as LeafletMap.
 */

maplibregl.setWorkerUrl(`/vendor/maplibre-gl-worker-${maplibregl.getVersion()}.mjs`);

/** Stadia API key from the raster tile URLs (if set), reused for the vector style. */
const STADIA_KEY = (process.env.NEXT_PUBLIC_TILE_DARK ?? '').match(/[?&]api_key=([^&]+)/)?.[1] ?? '';
const withKey = (u: string) => (STADIA_KEY && !u.includes('api_key=') ? `${u}${u.includes('?') ? '&' : '?'}api_key=${STADIA_KEY}` : u);
const STYLES = {
  dark: withKey(process.env.NEXT_PUBLIC_MAP_STYLE_DARK || 'https://tiles.stadiamaps.com/styles/alidade_smooth_dark.json'),
  light: withKey(process.env.NEXT_PUBLIC_MAP_STYLE_LIGHT || 'https://tiles.stadiamaps.com/styles/alidade_smooth.json'),
};
const FONT = ['Stadia Semibold'];

/** Palette mirrors app/globals.css (pins: ink/paper pills, status by tone, brass for ≥50 kW DC). */
const PALETTE = {
  dark: { pill: '#0c0c0f', pillEdge: '#2a2a30', text: '#fafafa', muted: '#8b8b95', sel: '#fafafa', selText: '#09090b', accent: '#c8a97e', ok: '#fafafa', busy: '#c99a45', off: '#c9554b', unknown: '#6b6b75', user: '#c8a97e' },
  light: { pill: '#ffffff', pillEdge: '#d4d4d8', text: '#09090b', muted: '#71717a', sel: '#09090b', selText: '#fafafa', accent: '#8a6a3b', ok: '#09090b', busy: '#a9741f', off: '#a63a32', unknown: '#a1a1aa', user: '#8a6a3b' },
};
type Theme = keyof typeof PALETTE;

/** The app speaks Leaflet zoom (256-px tiles); MapLibre's 512-px zoom is one level lower for the same view. */
const Z = 1;
const toML = (z: number) => z - Z;
const fromML = (z: number) => z + Z;

const SRC = 'aa-stations';
const USER_SRC = 'aa-user';

function toGeoJSON(stations: Station[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: stations.map((s) => {
      const kw = formatKw(s.maxKw);
      return {
        type: 'Feature',
        id: s.id,
        geometry: { type: 'Point', coordinates: [s.lng, s.lat] },
        properties: { id: s.id, kw, unit: kw === '—' ? '' : ' kW', status: s.status, hp: isHighPowerDc(s) },
      };
    }),
  };
}

/**
 * Pins are drawn as complete bitmaps (pill + status dot + kW, in the app's own mono font) the first
 * time the map asks for one ("styleimagemissing"), so they look exactly like the rest of the UI and
 * don't depend on the map style's fonts. Image id: pin|<status>|<kw>|<hp 0/1>|<selected 0/1>.
 */
const PIN_ID_EXPR = (sel: boolean): ExpressionSpecification => [
  'concat', 'pin|',
  ['match', ['get', 'status'], ['operational', 'busy', 'offline'], ['get', 'status'], 'unknown'],
  '|', ['get', 'kw'], '|', ['case', ['get', 'hp'], '1', '0'], sel ? '|1' : '|0',
];

function monoFamily(): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--font-mono').trim();
  return v || 'ui-monospace, monospace';
}

function drawPin(id: string, theme: Theme): { data: ImageData; pixelRatio: number } | null {
  const [, status, kw, hp, sel] = id.split('|');
  if (!status || kw === undefined) return null;
  const p = PALETTE[theme];
  const selected = sel === '1';
  const dpr = Math.max(2, Math.ceil(window.devicePixelRatio || 1));
  const family = monoFamily();
  const kwFont = `600 11px ${family}`;
  const unitFont = `400 9px ${family}`;
  const unit = kw === '—' ? '' : 'kW';

  const m = document.createElement('canvas').getContext('2d')!;
  m.font = kwFont;
  const kwW = m.measureText(kw).width;
  m.font = unitFont;
  const unitW = unit ? m.measureText(unit).width + 2 : 0;
  const h = 24;
  const w = Math.ceil(9 + 6 + 5 + kwW + unitW + 9);

  const c = document.createElement('canvas');
  c.width = (w + 2) * dpr;
  c.height = (h + 2) * dpr;
  const g = c.getContext('2d')!;
  g.scale(dpr, dpr);
  g.translate(1, 1);
  // pill
  g.beginPath();
  g.roundRect(0.5, 0.5, w - 1, h - 1, h / 2);
  g.fillStyle = selected ? p.sel : p.pill;
  g.fill();
  g.lineWidth = 1;
  g.strokeStyle = selected ? p.sel : p.pillEdge;
  g.stroke();
  // status dot
  const dot = { operational: selected ? p.selText : p.ok, busy: p.busy, offline: p.off }[status as 'operational'] ?? p.unknown;
  g.beginPath();
  g.arc(12, h / 2, 3, 0, Math.PI * 2);
  g.fillStyle = dot;
  g.fill();
  // kW figure (brass for ≥50 kW DC) + unit
  g.textBaseline = 'middle';
  g.font = kwFont;
  g.fillStyle = selected ? p.selText : hp === '1' ? p.accent : kw === '—' ? p.muted : p.text;
  g.fillText(kw, 20, h / 2 + 0.5);
  if (unit) {
    g.font = unitFont;
    g.fillStyle = selected ? p.selText : p.muted;
    g.fillText(unit, 20 + kwW + 2, h / 2 + 1);
  }
  return { data: g.getImageData(0, 0, c.width, c.height), pixelRatio: dpr };
}

/** Create every pin bitmap a station set needs *before* the data reaches the map (layout won't wait). */
function ensurePinImages(map: MLMap, stations: Station[], theme: Theme) {
  for (const st of stations) {
    const status = ['operational', 'busy', 'offline'].includes(st.status) ? st.status : 'unknown';
    const kw = formatKw(st.maxKw);
    const hp = isHighPowerDc(st) ? 1 : 0;
    for (const sel of [0, 1]) {
      const id = `pin|${status}|${kw}|${hp}|${sel}`;
      if (map.hasImage(id)) continue;
      const img = drawPin(id, theme);
      if (img) map.addImage(id, img.data, { pixelRatio: img.pixelRatio });
    }
  }
}

function installLayers(map: MLMap, theme: Theme, stations: Station[], selectedId: string | null, user: { lat: number; lng: number } | null) {
  const p = PALETTE[theme];
  ensurePinImages(map, stations, theme);

  if (!map.getSource(SRC)) {
    map.addSource(SRC, { type: 'geojson', data: toGeoJSON(stations), cluster: true, clusterRadius: 52, clusterMaxZoom: toML(16) - 1 /* = Leaflet's disableClusteringAtZoom 16 */ });
  }
  if (!map.getSource(USER_SRC)) {
    map.addSource(USER_SRC, { type: 'geojson', data: userGeo(user) });
  }

  map.addLayer({
    id: 'aa-clusters',
    type: 'circle',
    source: SRC,
    filter: ['has', 'point_count'],
    paint: {
      'circle-color': p.pill,
      'circle-stroke-color': p.pillEdge,
      'circle-stroke-width': 1,
      'circle-radius': ['step', ['get', 'point_count'], 15, 10, 18, 50, 22],
    },
  });
  map.addLayer({
    id: 'aa-cluster-count',
    type: 'symbol',
    source: SRC,
    filter: ['has', 'point_count'],
    layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': FONT, 'text-size': 12, 'text-allow-overlap': true },
    paint: { 'text-color': p.text },
  });
  map.addLayer({
    id: 'aa-pins',
    type: 'symbol',
    source: SRC,
    filter: ['all', ['!', ['has', 'point_count']], ['!=', ['get', 'id'], selectedId ?? '']],
    layout: {
      'icon-image': PIN_ID_EXPR(false),
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
      'symbol-sort-key': ['case', ['get', 'hp'], 1, 0],
    },
  });
  map.addLayer({
    id: 'aa-pin-selected',
    type: 'symbol',
    source: SRC,
    filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'id'], selectedId ?? '__none__']],
    layout: { 'icon-image': PIN_ID_EXPR(true), 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-size': 1.08 },
  });
  map.addLayer({
    id: 'aa-user-halo',
    type: 'circle',
    source: USER_SRC,
    paint: { 'circle-radius': 13, 'circle-color': p.user, 'circle-opacity': 0.22 },
  });
  map.addLayer({
    id: 'aa-user',
    type: 'circle',
    source: USER_SRC,
    paint: { 'circle-radius': 6, 'circle-color': p.user, 'circle-stroke-color': theme === 'dark' ? '#09090b' : '#ffffff', 'circle-stroke-width': 2 },
  });
}

function userGeo(u: { lat: number; lng: number } | null): GeoJSON.FeatureCollection {
  return { type: 'FeatureCollection', features: u ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: [u.lng, u.lat] }, properties: {} }] : [] };
}

function setSelectedFilter(map: MLMap, selectedId: string | null) {
  if (!map.getLayer('aa-pins')) return;
  map.setFilter('aa-pins', ['all', ['!', ['has', 'point_count']], ['!=', ['get', 'id'], selectedId ?? '']]);
  map.setFilter('aa-pin-selected', ['all', ['!', ['has', 'point_count']], ['==', ['get', 'id'], selectedId ?? '__none__']]);
}

export default function VectorMap(props: MapAdapterProps & { onFail?: () => void }) {
  const { initial, theme, stations, selectedId, onSelect, onViewportChange, flyTo, userLocation, onFail } = props;
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const live = useRef({ stations, selectedId, userLocation, theme, onSelect, onViewportChange });
  live.current = { stations, selectedId, userLocation, theme, onSelect, onViewportChange };

  // Create once.
  useEffect(() => {
    if (!el.current) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let map: MLMap;
    try {
      map = new maplibregl.Map({
        container: el.current,
        style: STYLES[live.current.theme],
        center: [initial.lng, initial.lat],
        zoom: toML(initial.zoom),
        minZoom: toML(3),
        maxZoom: toML(19),
        attributionControl: { compact: true },
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        fadeDuration: reduce ? 0 : 250,
        cooperativeGestures: false,
      });
    } catch {
      onFail?.(); // no WebGL: fall back to Leaflet
      return;
    }
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    mapRef.current = map;
    // Opt-in debug handle for diagnosing map issues: open the site with ?debugmap.
    if (new URLSearchParams(window.location.search).has('debugmap')) (window as unknown as { __aaMap?: MLMap }).__aaMap = map;

    const report = () => {
      const b = map.getBounds();
      const c = map.getCenter();
      live.current.onViewportChange({
        west: b.getWest(),
        south: b.getSouth(),
        east: b.getEast(),
        north: b.getNorth(),
        zoom: fromML(map.getZoom()),
        center: { lat: c.lat, lng: c.lng },
      });
    };

    // (Re)install our layers whenever a style finishes loading (first load and theme switches).
    // Draw pin bitmaps on demand (also after theme switches, which clear the style's images).
    map.on('styleimagemissing', (e) => {
      if (!e.id.startsWith('pin|') || map.hasImage(e.id)) return;
      const img = drawPin(e.id, live.current.theme);
      if (img) map.addImage(e.id, img.data, { pixelRatio: img.pixelRatio });
    });
    map.on('style.load', () => {
      const l = live.current;
      installLayers(map, l.theme, l.stations, l.selectedId, l.userLocation);
    });
    // Report the view immediately (bounds are known before tiles load), so stations load in
    // parallel with the map instead of after every tile has arrived.
    requestAnimationFrame(report);
    map.on('moveend', report);

    const pick = (e: MapLayerMouseEvent) => {
      const id = e.features?.[0]?.properties?.id;
      if (typeof id === 'string') live.current.onSelect(id);
    };
    map.on('click', 'aa-pins', pick);
    map.on('click', 'aa-pin-selected', pick);
    map.on('click', 'aa-clusters', async (e) => {
      const f = e.features?.[0];
      if (!f) return;
      const zoom = await (map.getSource(SRC) as GeoJSONSource).getClusterExpansionZoom(f.properties.cluster_id);
      map.easeTo({ center: (f.geometry as GeoJSON.Point).coordinates as [number, number], zoom: zoom + 0.25, duration: reduce ? 0 : 450 });
    });
    for (const layer of ['aa-pins', 'aa-pin-selected', 'aa-clusters']) {
      map.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'));
      map.on('mouseleave', layer, () => (map.getCanvas().style.cursor = ''));
    }
    map.on('error', (e) => {
      // A broken style (e.g. tile key refused) shouldn't leave a blank screen.
      if (!map.isStyleLoaded() && /style|401|403/i.test(String(e.error?.message ?? ''))) onFail?.();
    });

    return () => {
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Data updates (only when the area set changes, not on every pan).
  useEffect(() => {
    const map = mapRef.current;
    const src = map?.getSource(SRC) as GeoJSONSource | undefined;
    if (!map || !src) return;
    ensurePinImages(map, stations, live.current.theme);
    src.setData(toGeoJSON(stations));
  }, [stations]);

  useEffect(() => {
    if (mapRef.current) setSelectedFilter(mapRef.current, selectedId);
  }, [selectedId]);

  useEffect(() => {
    const src = mapRef.current?.getSource(USER_SRC) as GeoJSONSource | undefined;
    src?.setData(userGeo(userLocation));
  }, [userLocation]);

  // Theme switch: swap style; layers re-install on 'style.load'.
  const firstTheme = useRef(theme);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || theme === firstTheme.current) return;
    firstTheme.current = theme;
    map.setStyle(STYLES[theme], { diff: false });
  }, [theme]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyTo) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    map.flyTo({
      center: [flyTo.lng, flyTo.lat],
      zoom: flyTo.zoom != null ? toML(flyTo.zoom) : Math.max(map.getZoom(), toML(13)),
      offset: flyTo.offset ?? [0, 0],
      duration: reduce ? 0 : 800,
      essential: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flyTo?.nonce]);

  return <div ref={el} className="aa-vector h-full w-full" />;
}
