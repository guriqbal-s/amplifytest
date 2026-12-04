'use client';

import { AdvancedMarker, APILoadingStatus, APIProvider, Map, useApiLoadingStatus, useMap } from '@vis.gl/react-google-maps';
import { memo, useEffect, useMemo, useState } from 'react';
import { inBounds, offsetCenter } from '@/lib/geo';
import type { Bounds, Station } from '@/lib/types';
import { pinHtml } from './pins';
import type { MapAdapterProps } from './types';

const MAX_MARKERS = 150; // Google markers aren't clustered here; keep the DOM light.

type AuthWindow = Window & { gm_authFailure?: () => void };
let refused = false; // Google says so once per page load; remember it for a second try

/** Bad key, blocked referrer, billing off, or script blocked: hand back to the free map. */
function FailureWatcher({ onFail }: { onFail?: () => void }) {
  const status = useApiLoadingStatus();
  // Google reports a refused key only through this global callback.
  useEffect(() => {
    const w = window as AuthWindow;
    w.gm_authFailure = () => {
      refused = true;
      onFail?.();
    };
    if (refused) onFail?.();
    return () => {
      delete w.gm_authFailure;
    };
  }, [onFail]);
  useEffect(() => {
    if (status === APILoadingStatus.FAILED) onFail?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);
  return null;
}

function FlyController({ flyTo }: Pick<MapAdapterProps, 'flyTo'>) {
  const map = useMap();
  useEffect(() => {
    if (!map || !flyTo) return;
    const zoom = flyTo.zoom ?? Math.max(map.getZoom() ?? 13, 13);
    const center = offsetCenter(flyTo.lat, flyTo.lng, zoom, flyTo.offset);
    if (map.getZoom() === zoom) map.panTo(center);
    else map.moveCamera({ center, zoom });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, flyTo?.nonce]);
  return null;
}

const Pin = memo(function Pin({ s, selected, onSelect }: { s: Station; selected: boolean; onSelect: MapAdapterProps['onSelect'] }) {
  return (
    <AdvancedMarker
      position={{ lat: s.lat, lng: s.lng }}
      zIndex={selected ? 100 : 10}
      onClick={() => onSelect(s.id)}
      title={s.name}
    >
      <div style={{ width: 66 }} dangerouslySetInnerHTML={{ __html: pinHtml(s, selected) }} />
    </AdvancedMarker>
  );
});

export default function GoogleMapAdapter({
  initial,
  theme,
  stations,
  selectedId,
  onSelect,
  onViewportChange,
  flyTo,
  userLocation,
  onFail,
}: MapAdapterProps & { onFail?: () => void }) {
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY!;
  // Cloud-styled Map IDs (one dark, one light). DEMO_MAP_ID keeps AdvancedMarker working unstyled.
  const mapId =
    (theme === 'dark' ? process.env.NEXT_PUBLIC_GOOGLE_MAP_ID_DARK : process.env.NEXT_PUBLIC_GOOGLE_MAP_ID_LIGHT) ||
    'DEMO_MAP_ID';

  // Spend the marker budget on what's on screen, not on the padded area around it.
  const [view, setView] = useState<Bounds | null>(null);
  const visible = useMemo(
    () => (view ? stations.filter((s) => inBounds(s.lat, s.lng, view)) : stations).slice(0, MAX_MARKERS),
    [stations, view],
  );

  return (
    <APIProvider apiKey={apiKey} region="IN" language="en">
      <FailureWatcher onFail={onFail} />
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
        // `idle` fires once per move; `bounds_changed` fires every frame and re-rendered the whole app.
        onIdle={({ map }) => {
          const b = map.getBounds()?.toJSON();
          const c = map.getCenter()?.toJSON();
          if (!b || !c) return;
          setView(b);
          onViewportChange({ west: b.west, south: b.south, east: b.east, north: b.north, zoom: map.getZoom() ?? initial.zoom, center: c });
        }}
      >
        <FlyController flyTo={flyTo} />
        {userLocation && (
          <AdvancedMarker position={userLocation} zIndex={1}>
            <div className="aa-user" />
          </AdvancedMarker>
        )}
        {visible.map((s) => (
          <Pin key={s.id} s={s} selected={s.id === selectedId} onSelect={onSelect} />
        ))}
      </Map>
    </APIProvider>
  );
}
