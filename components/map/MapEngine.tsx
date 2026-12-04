'use client';

import dynamic from 'next/dynamic';
import { memo, useEffect, useState } from 'react';
import type { EngineKind } from '@/lib/types';
import type { MapAdapterProps } from './types';

const Skeleton = () => <div className="h-full w-full bg-bg" aria-busy="true" />;
const VectorMap = dynamic(() => import('./VectorMap'), { ssr: false, loading: Skeleton });
const LeafletMap = dynamic(() => import('./LeafletMap'), { ssr: false, loading: Skeleton });

/**
 * The vector map needs *hardware* WebGL. Without it (old devices, blocked GPU drivers, VMs) the
 * browser falls back to software rendering (SwiftShader / llvmpipe), where the vector map is far
 * slower than Leaflet's image tiles, so those devices get Leaflet instead.
 */
let hardwareWebgl: boolean | undefined; // probed once per page: the answer can't change

function webglAvailable(): boolean {
  if (hardwareWebgl !== undefined) return hardwareWebgl;
  hardwareWebgl = probeWebgl();
  return hardwareWebgl;
}

function probeWebgl(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) return false;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext(); // free the probe context
    return !/swiftshader|llvmpipe|softpipe|software|basic render driver/i.test(renderer);
  } catch {
    return false;
  }
}
const GoogleMapAdapter = dynamic(() => import('./GoogleMapAdapter'), { ssr: false, loading: Skeleton });

export type FallbackReason = 'no_key' | 'google_cap' | 'error' | 'no_webgl' | 'vector_error';

interface Props extends MapAdapterProps {
  engine: EngineKind;
  /** Called when Google or the Smooth (vector) map was requested but can't be used; parent switches back to 'leaflet'. */
  onFallback: (reason: FallbackReason) => void;
}

const GATE_KEY = 'ampatlas:gmaps-gate';

/**
 * Pluggable map engine. The free map is Leaflet (raster, light to load); "Smooth map" is MapLibre
 * (vector, GPU), opt-in and only on hardware WebGL.
 * Google is used only when (a) a public key exists and (b) the server-side
 * monthly counter still has headroom — checked once per browser session,
 * which matches how Maps JS "map loads" are billed.
 */
function MapEngine({ engine, onFallback, ...adapterProps }: Props) {
  const [googleOk, setGoogleOk] = useState(false);

  // Smooth map requested on a device without hardware WebGL → stay on Leaflet and say why.
  const vectorOk = engine === 'vector' && typeof document !== 'undefined' && webglAvailable();
  useEffect(() => {
    if (engine === 'vector' && !webglAvailable()) onFallback('no_webgl');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine]);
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

  if (engine === 'google' && googleOk) return <GoogleMapAdapter {...adapterProps} onFail={() => onFallback('error')} />;
  if (vectorOk) return <VectorMap {...adapterProps} onFail={() => onFallback('vector_error')} />;
  return <LeafletMap {...adapterProps} />;
}

// The map only re-renders when its own inputs change, not on every toast or list update.
export default memo(MapEngine);
