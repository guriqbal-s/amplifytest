'use client';

import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import L from 'leaflet';
import 'leaflet.markercluster';
import { useEffect, useRef } from 'react';
import { MapContainer, TileLayer, ZoomControl, useMap, useMapEvents } from 'react-leaflet';
import type { Station } from '@/lib/types';
import type { MapAdapterProps } from './types';
import { formatKw } from '@/lib/format';
import { offsetCenter } from '@/lib/geo';
import { pinHtml } from './pins';

// Default: Stadia Maps (no key needed on localhost; for a public domain register it in a
// free Stadia account). CARTO's basemaps now return "API KEY REQUIRED" placeholder tiles.
const TILE_ATTR =
  process.env.NEXT_PUBLIC_TILE_ATTRIBUTION ||
  '&copy; <a href="https://stadiamaps.com/">Stadia Maps</a> &copy; <a href="https://openmaptiles.org/">OpenMapTiles</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const TILES = {
  dark: process.env.NEXT_PUBLIC_TILE_DARK || 'https://tiles.stadiamaps.com/tiles/alidade_smooth_dark/{z}/{x}/{y}{r}.png',
  light: process.env.NEXT_PUBLIC_TILE_LIGHT || 'https://tiles.stadiamaps.com/tiles/alidade_smooth/{z}/{x}/{y}{r}.png',
};

const pinIcon = (s: Station, selected: boolean) =>
  L.divIcon({ className: '', html: pinHtml(s, selected), iconSize: [66, 26], iconAnchor: [33, 13] });

function ViewportReporter({ onViewportChange }: Pick<MapAdapterProps, 'onViewportChange'>) {
  const map = useMap();
  const report = () => {
    const b = map.getBounds();
    const c = map.getCenter();
    onViewportChange({
      west: b.getWest(),
      south: b.getSouth(),
      east: b.getEast(),
      north: b.getNorth(),
      zoom: map.getZoom(),
      center: { lat: c.lat, lng: c.lng },
    });
  };
  useMapEvents({ moveend: report }); // also fires after every zoom
  useEffect(() => {
    map.whenReady(report);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);
  return null;
}

function FlyController({ flyTo }: Pick<MapAdapterProps, 'flyTo'>) {
  const map = useMap();
  useEffect(() => {
    if (!flyTo) return;
    const zoom = flyTo.zoom ?? Math.max(map.getZoom(), 13);
    // Leaflet has no flyTo offset: move the centre so the target lands `offset` px from it.
    const target = offsetCenter(flyTo.lat, flyTo.lng, zoom, flyTo.offset);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) map.setView(target, zoom, { animate: false });
    else map.flyTo(target, zoom, { duration: 0.8 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flyTo?.nonce]);
  return null;
}

function UserDot({ userLocation }: Pick<MapAdapterProps, 'userLocation'>) {
  const map = useMap();
  useEffect(() => {
    if (!userLocation) return;
    const m = L.marker([userLocation.lat, userLocation.lng], {
      icon: L.divIcon({ className: '', html: '<div class="aa-user"></div>', iconSize: [14, 14], iconAnchor: [7, 7] }),
      interactive: false,
      keyboard: false,
    }).addTo(map);
    return () => {
      m.remove();
    };
  }, [map, userLocation]);
  return null;
}

function ClusterLayer({ stations, selectedId, onSelect }: Pick<MapAdapterProps, 'stations' | 'selectedId' | 'onSelect'>) {
  const map = useMap();
  const groupRef = useRef<L.MarkerClusterGroup | null>(null);
  const markers = useRef(new Map<string, { marker: L.Marker; station: Station }>());
  const selectedRef = useRef<string | null>(selectedId);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  useEffect(() => {
    const group = L.markerClusterGroup({
      showCoverageOnHover: false,
      spiderfyOnMaxZoom: true,
      disableClusteringAtZoom: 16,
      maxClusterRadius: 52,
      iconCreateFunction: (cluster) =>
        L.divIcon({
          className: '',
          html: `<div class="aa-cluster">${cluster.getChildCount()}</div>`,
          iconSize: [36, 36],
        }),
    });
    groupRef.current = group;
    map.addLayer(group);
    const store = markers.current;
    return () => {
      map.removeLayer(group);
      groupRef.current = null;
      store.clear();
    };
  }, [map]);

  // Apply only the difference when the station set changes: unchanged pins stay put.
  useEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    const known = markers.current;
    const next = new Set(stations.map((s) => s.id));
    const gone: L.Marker[] = [];
    for (const [id, { marker }] of known) {
      if (next.has(id)) continue;
      gone.push(marker);
      known.delete(id);
    }
    const added: L.Marker[] = [];
    for (const s of stations) {
      const selected = s.id === selectedRef.current;
      const old = known.get(s.id);
      if (old) {
        if (old.station.lat === s.lat && old.station.lng === s.lng) {
          if (pinHtml(old.station, selected) !== pinHtml(s, selected)) old.marker.setIcon(pinIcon(s, selected));
          old.station = s;
          continue;
        }
        gone.push(old.marker);
      }
      const marker = L.marker([s.lat, s.lng], {
        icon: pinIcon(s, selected),
        keyboard: false,
        title: s.maxKw > 0 ? `${s.name} · ${formatKw(s.maxKw)} kW` : s.name,
        zIndexOffset: selected ? 1000 : 0,
      });
      marker.on('click', () => onSelectRef.current(s.id));
      known.set(s.id, { marker, station: s });
      added.push(marker);
    }
    if (gone.length) group.removeLayers(gone);
    if (added.length) group.addLayers(added);
  }, [stations]);

  // Selection only swaps two icons — no rebuild, no cluster flicker.
  useEffect(() => {
    const prev = selectedRef.current;
    selectedRef.current = selectedId;
    for (const id of [prev, selectedId]) {
      if (!id) continue;
      const e = markers.current.get(id);
      if (e) {
        e.marker.setIcon(pinIcon(e.station, id === selectedId));
        e.marker.setZIndexOffset(id === selectedId ? 1000 : 0);
      }
    }
  }, [selectedId]);

  return null;
}

export default function LeafletMap(props: MapAdapterProps) {
  const { initial, theme, stations, selectedId, onSelect, onViewportChange, flyTo, userLocation } = props;
  return (
    <MapContainer
      center={[initial.lat, initial.lng]}
      zoom={initial.zoom}
      zoomControl={false}
      minZoom={3}
      preferCanvas
      className="h-full w-full"
      worldCopyJump
    >
      {/* `{r}` already asks for @2x tiles; detectRetina on top of it would download 4× as many. */}
      <TileLayer
        key={theme}
        url={TILES[theme]}
        attribution={TILE_ATTR}
        subdomains="abcd"
        maxZoom={19}
        detectRetina={!TILES[theme].includes('{r}')}
      />
      <ZoomControl position="bottomright" />
      <ViewportReporter onViewportChange={onViewportChange} />
      <FlyController flyTo={flyTo} />
      <UserDot userLocation={userLocation} />
      <ClusterLayer stations={stations} selectedId={selectedId} onSelect={onSelect} />
    </MapContainer>
  );
}
