'use client';

import { AdvancedMarker, APIProvider, Map, useMap } from '@vis.gl/react-google-maps';
import { useEffect } from 'react';
import type { MapAdapterProps } from './types';
import { pinHtml } from './pins';

const MAX_MARKERS = 150; // Google markers aren't clustered here; keep the DOM light.

function FlyController({ flyTo }: Pick<MapAdapterProps, 'flyTo'>) {
  const map = useMap();
  useEffect(() => {
    if (!map || !flyTo) return;
    map.panTo({ lat: flyTo.lat, lng: flyTo.lng });
    map.setZoom(flyTo.zoom ?? Math.max(map.getZoom() ?? 13, 13));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, flyTo?.nonce]);
  return null;
}

export default function GoogleMapAdapter({
  initial,
  theme,
  stations,
  selectedId,
  onSelect,
  onViewportChange,
  flyTo,
  userLocation,
}: MapAdapterProps) {
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY!;
  // Cloud-styled Map IDs (one dark, one light). DEMO_MAP_ID keeps AdvancedMarker working unstyled.
  const mapId =
    (theme === 'dark' ? process.env.NEXT_PUBLIC_GOOGLE_MAP_ID_DARK : process.env.NEXT_PUBLIC_GOOGLE_MAP_ID_LIGHT) ||
    'DEMO_MAP_ID';

  return (
    <APIProvider apiKey={apiKey} region="IN" language="en">
      <Map
        key={`${mapId}:${theme}`}
        className="h-full w-full"
        mapId={mapId}
        colorScheme={theme === 'dark' ? 'DARK' : 'LIGHT'}
        defaultCenter={{ lat: initial.lat, lng: initial.lng }}
        defaultZoom={initial.zoom}
        gestureHandling="greedy"
        disableDefaultUI
        clickableIcons={false}
        onClick={() => onSelect(null)}
        onBoundsChanged={(e) => {
          const b = e.detail.bounds;
          onViewportChange({
            west: b.west,
            south: b.south,
            east: b.east,
            north: b.north,
            zoom: e.detail.zoom,
            center: { lat: e.detail.center.lat, lng: e.detail.center.lng },
          });
        }}
      >
        <FlyController flyTo={flyTo} />
        {userLocation && (
          <AdvancedMarker position={userLocation} zIndex={1}>
            <div className="aa-user" />
          </AdvancedMarker>
        )}
        {stations.slice(0, MAX_MARKERS).map((s) => (
          <AdvancedMarker
            key={s.id}
            position={{ lat: s.lat, lng: s.lng }}
            zIndex={s.id === selectedId ? 100 : 10}
            onClick={() => onSelect(s.id)}
            title={`${s.name} · ${s.maxKw} kW`}
          >
            <div style={{ width: 66 }} dangerouslySetInnerHTML={{ __html: pinHtml(s, s.id === selectedId) }} />
          </AdvancedMarker>
        ))}
      </Map>
    </APIProvider>
  );
}
