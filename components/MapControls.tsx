'use client';

import { Check, Crosshair, Layers, Loader2, Moon, Sun } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Theme } from '@/lib/hooks';
import type { EngineKind } from '@/lib/types';

const ENGINES: { key: EngineKind; label: string; hint: string }[] = [
  { key: 'leaflet', label: 'Free map', hint: 'Light and fast on any device' },
  { key: 'vector', label: 'Smooth map', hint: 'Fluid zoom, uses your graphics chip' },
  { key: 'google', label: 'Google Maps', hint: 'Google map and place search' },
];

interface Props {
  engine: EngineKind;
  onEngine: (e: EngineKind) => void;
  theme: Theme;
  onToggleTheme: () => void;
  onLocate: () => void;
  locating: boolean;
  located: boolean;
  className?: string;
}

/** Map type, theme and locate, stacked at the thumb side of the map. */
export default function MapControls({ engine, onEngine, theme, onToggleTheme, onLocate, locating, located, className = '' }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [open]);

  return (
    <div
      ref={root}
      className={`flex flex-col gap-2 ${className} ${open ? '!z-30' : ''}`}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        e.preventDefault();
        setOpen(false);
      }}
    >
      <div className="relative">
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-label="Map type" title="Map type" className="map-btn">
          <Layers size={18} />
        </button>
        {open && (
          <div role="group" aria-label="Map type" className="glass-strong absolute bottom-0 right-full mr-2 w-60 rounded-2xl p-1.5 animate-fade-in">
            {ENGINES.map((e) => (
              <button
                key={e.key}
                type="button"
                aria-pressed={engine === e.key}
                onClick={() => {
                  setOpen(false);
                  if (e.key !== engine) onEngine(e.key);
                }}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-fg/5 active:bg-fg/10"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px]">{e.label}</span>
                  <span className="block text-[12px] text-muted">{e.hint}</span>
                </span>
                {engine === e.key && <Check size={16} className="shrink-0 text-sel" aria-hidden />}
              </button>
            ))}
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={onToggleTheme}
        aria-label={theme === 'dark' ? 'Use light theme' : 'Use dark theme'}
        title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
        className="map-btn"
      >
        {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
      </button>
      <button type="button" onClick={onLocate} disabled={locating} aria-label="Show my location" title="My location" className="map-btn">
        {locating ? <Loader2 size={18} className="animate-spin" /> : <Crosshair size={18} className={located ? 'text-sel' : ''} />}
      </button>
    </div>
  );
}
