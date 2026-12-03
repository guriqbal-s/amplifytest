import type { EngineKind, Station } from '@/lib/types';

export interface MapViewport {
  west: number;
  south: number;
  east: number;
  north: number;
  zoom: number;
  center: { lat: number; lng: number };
}

export interface FlyTarget {
  lat: number;
  lng: number;
  zoom?: number;
  nonce: number;
  /** Pixels to shift the target from the map's centre (e.g. above a bottom sheet). */
  offset?: [number, number];
}

export interface LatLng {
  lat: number;
  lng: number;
}

/** Contract every map adapter implements — this is what makes MapEngine pluggable. */
export interface MapAdapterProps {
  stations: Station[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onViewportChange: (v: MapViewport) => void;
  flyTo: FlyTarget | null;
  userLocation: LatLng | null;
  theme: 'dark' | 'light';
  initial: { lat: number; lng: number; zoom: number };
}

export type { EngineKind };
