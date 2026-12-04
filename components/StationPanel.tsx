'use client';

import { memo } from 'react';
import { formatKw } from '@/lib/format';
import type { Bookmark } from '@/lib/hooks';
import type { Station, StationsMeta } from '@/lib/types';
import StationList from './StationList';

export type PanelTab = 'nearby' | 'saved';

interface Props {
  tab: PanelTab;
  onTab: (t: PanelTab) => void;
  stations: Station[];
  saved: Bookmark[];
  selectedId: string | null;
  onSelect: (s: Station) => void;
  onOpenSaved: (b: Bookmark) => void;
  meta: StationsMeta | null;
  loading: boolean;
  failed: boolean;
  tooFar: boolean;
}

const MAX_ROWS = 150;

/** Nearby / Saved lists: the desktop side panel and the phone's bottom sheet share this. */
function StationPanel({ tab, onTab, stations, saved, selectedId, onSelect, onOpenSaved, meta, loading, failed, tooFar }: Props) {
  const tabs: [PanelTab, string, number][] = [
    ['nearby', 'Nearby', stations.length],
    ['saved', 'Saved', saved.length],
  ];
  const empty = tooFar
    ? 'Zoom in to load chargers.'
    : failed
      ? 'Could not load chargers. Move the map to try again.'
      : 'No chargers match this view. Try another filter or zoom out.';

  return (
    <>
      <div className="flex items-center gap-3 px-4 pb-3 pt-1 max-md:pr-16 md:pt-3">
        <div role="group" aria-label="List" className="flex gap-1 rounded-full bg-fg/5 p-1">
          {tabs.map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              aria-pressed={tab === key}
              onClick={() => onTab(key)}
              className={`h-8 rounded-full px-3 text-[13px] transition-colors ${tab === key ? 'bg-fg font-medium text-bg' : 'text-muted hover:text-fg'}`}
            >
              {label}
              {count > 0 && <span className="ml-1.5 tabular-nums opacity-60">{count}</span>}
            </button>
          ))}
        </div>
        {loading && <span className="animate-pulse text-[12px] text-muted">Updating…</span>}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t">
        {tab === 'nearby' ? (
          <StationList
            stations={stations.length > MAX_ROWS ? stations.slice(0, MAX_ROWS) : stations}
            selectedId={selectedId}
            onSelect={onSelect}
            loading={(loading || meta === null) && !tooFar && !failed}
            empty={empty}
          />
        ) : saved.length === 0 ? (
          <p className="px-6 py-10 text-center text-[13px] text-muted">Save a charger and it will be kept here.</p>
        ) : (
          <ul className="divide-y divide-hair">
            {saved.map((b) => (
              <li key={b.id}>
                <button
                  type="button"
                  className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-fg/5 active:bg-fg/10"
                  onClick={() => onOpenSaved(b)}
                >
                  <span className="truncate text-[14px]">{b.name}</span>
                  <span className="mono shrink-0 text-[13px]">
                    {formatKw(b.maxKw)} <span className="text-[11px] text-muted">kW</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {meta && (
        <p className="border-t px-4 py-2 text-[11px] leading-relaxed text-muted">
          {meta.sources.includes('demo') ? 'Demo data, not real chargers. ' : ''}
          {meta.attribution}
        </p>
      )}
    </>
  );
}

export default memo(StationPanel);
