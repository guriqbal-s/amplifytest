'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { areaKey, contains, findCovering, forgetAll, paddedArea, remember, type AreaData } from './areaCache';
import type { Bounds, FilterKey, Station, StationsMeta } from './types';

export const MIN_FETCH_ZOOM = 8;
const NONE: Station[] = [];

/**
 * Stations for a padded area around the view (see areaCache). Small pans and returning to a recent
 * area need no request; otherwise a short debounce, keeping the current pins on screen meanwhile.
 */
export function useStations(viewport: (Bounds & { zoom: number }) | null, filter: FilterKey) {
  const [stations, setStations] = useState<Station[]>(NONE);
  const [meta, setMeta] = useState<StationsMeta | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);

  const area = useRef<AreaData | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const inflight = useRef<{ box: Bounds; filter: FilterKey; ctrl: AbortController } | null>(null);

  /** Drop any queued or running request, so a late answer can't replace the area now on screen. */
  const cancel = useCallback(() => {
    clearTimeout(timer.current);
    inflight.current?.ctrl.abort();
    inflight.current = null;
    setLoading(false);
  }, []);
  useEffect(() => cancel, [cancel]);

  /** Refetch everything (a report or photo changed live data). */
  const reload = useCallback(() => {
    forgetAll();
    area.current = null;
    cancel();
    setVersion((n) => n + 1);
  }, [cancel]);

  useEffect(() => {
    if (!viewport) return;
    if (viewport.zoom < MIN_FETCH_ZOOM) {
      area.current = null;
      cancel();
      setStations(NONE);
      return;
    }
    const view = { west: viewport.west, south: viewport.south, east: viewport.east, north: viewport.north };
    const cur = area.current;
    if (cur && cur.filter === filter && contains(cur.box, view) && !cur.meta.truncated) return cancel();

    const cached = findCovering(view, filter);
    if (cached) {
      cancel();
      area.current = cached;
      setStations(cached.stations);
      setMeta(cached.meta);
      setFailed(false);
      return;
    }

    clearTimeout(timer.current);
    const running = inflight.current;
    if (running && running.filter === filter && contains(running.box, view)) return; // already on its way

    const box = paddedArea(view);
    const key = areaKey(box, filter);
    if (cur?.key === key) return cancel(); // truncated area: the same request would give the same answer

    timer.current = setTimeout(async () => {
      inflight.current?.ctrl.abort();
      const ctrl = new AbortController();
      inflight.current = { box, filter, ctrl };
      setLoading(true);
      try {
        const qs = new URLSearchParams({
          bbox: [box.west, box.south, box.east, box.north].join(','),
          filter,
          lat: ((box.north + box.south) / 2).toFixed(3),
          lng: ((box.east + box.west) / 2).toFixed(3),
        });
        const res = await fetch(`/api/stations?${qs}`, { signal: ctrl.signal });
        if (!res.ok) throw new Error(String(res.status));
        const json = (await res.json()) as { stations: Station[]; meta: StationsMeta };
        if (ctrl.signal.aborted) return;
        const entry: AreaData = { key, box, filter, stations: json.stations, meta: json.meta, at: Date.now() };
        remember(entry);
        area.current = entry;
        setStations(json.stations);
        setMeta(json.meta);
        setFailed(false);
      } catch {
        if (!ctrl.signal.aborted) setFailed(true);
      } finally {
        if (inflight.current?.ctrl === ctrl) {
          inflight.current = null;
          setLoading(false);
        }
      }
    }, 150);
  }, [viewport, filter, version, cancel]);

  return { stations, meta, loading, failed, reload };
}
