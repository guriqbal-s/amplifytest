'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import type { EngineKind } from '@/lib/types';
import type { MapAdapterProps } from './types';

const Skeleton = () => <div className="h-full w-full bg-bg" aria-busy="true" />;
const LeafletMap = dynamic(() => import('./LeafletMap'), { ssr: false, loading: Skeleton });
const GoogleMapAdapter = dynamic(() => import('./GoogleMapAdapter'), { ssr: false, loading: Skeleton });

export type FallbackReason = 'no_key' | 'google_cap' | 'error';

interface Props extends MapAdapterProps {
  engine: EngineKind;
  /** Called when Google was requested but can't be used; parent should switch back to 'leaflet'. */
  onFallback: (reason: FallbackReason) => void;
}

const GATE_KEY = 'ampatlas:gmaps-gate';

/**
 * Pluggable map engine. Leaflet is the default and always works.
 * Google is used only when (a) a public key exists and (b) the server-side
 * monthly counter still has headroom — checked once per browser session,
 * which matches how Maps JS "map loads" are billed.
 */
export default function MapEngine({ engine, onFallback, ...adapterProps }: Props) {
  const [googleOk, setGoogleOk] = useState(false);
  const hasKey = Boolean(process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY);

  useEffect(() => {
    if (engine !== 'google') {
      setGoogleOk(false);
      return;
    }
    if (!hasKey) {
      onFallback('no_key');
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        if (sessionStorage.getItem(GATE_KEY) === 'ok') {
          if (!cancelled) setGoogleOk(true);
          return;
        }
        const res = await fetch('/api/usage', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sku: 'maps_dynamic' }),
        });
        const gate = (await res.json()) as { allowed?: boolean };
        if (cancelled) return;
        if (gate.allowed) {
          sessionStorage.setItem(GATE_KEY, 'ok');
          setGoogleOk(true);
        } else onFallback('google_cap');
      } catch {
        if (!cancelled) onFallback('error');
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, hasKey]);

  return engine === 'google' && googleOk ? <GoogleMapAdapter {...adapterProps} /> : <LeafletMap {...adapterProps} />;
}
