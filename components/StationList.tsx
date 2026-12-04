'use client';

import { memo, useMemo } from 'react';
import { duplicateNames, formatKw, hasKnownPower, isDuplicateName, shortArea } from '@/lib/format';
import { formatKm } from '@/lib/geo';
import { STATUS_COLOR, STATUS_LABEL } from '@/lib/status';
import { PLUG_LABEL, type PlugType, type Station } from '@/lib/types';
import { isHighPowerDc } from './map/pins';

function StatusDot({ s }: { s: Station['status'] }) {
  return (
    <span
      title={STATUS_LABEL[s]}
      aria-label={STATUS_LABEL[s]}
      className="inline-block h-2 w-2 shrink-0 rounded-full"
      style={{ background: STATUS_COLOR[s] }}
    />
  );
}

export function PlugPills({ station, max = 3 }: { station: Station; max?: number }) {
  const plugs = [...new Set(station.connectors.map((c) => c.plug))] as PlugType[];
  return (
    <div className="flex flex-wrap items-center gap-1">
      {plugs.slice(0, max).map((p) => (
        <span key={p} className="rounded-full border px-2 py-0.5 text-[11px] text-muted">
          {PLUG_LABEL[p]}
        </span>
      ))}
      {plugs.length > max && <span className="text-[11px] text-muted">+{plugs.length - max}</span>}
    </div>
  );
}

/** Placeholder rows shaped like real ones, shown while the first results load. */
export function StationListSkeleton({ rows = 7 }: { rows?: number }) {
  return (
    <ul aria-hidden className="divide-y divide-hair">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="flex items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-3 animate-pulse rounded-full bg-fg/10" style={{ width: `${55 + ((i * 17) % 35)}%` }} />
            <div className="h-3 w-16 animate-pulse rounded-full bg-fg/5" />
          </div>
          <div className="space-y-2">
            <div className="ml-auto h-3 w-9 animate-pulse rounded-full bg-fg/10" />
            <div className="ml-auto h-2.5 w-7 animate-pulse rounded-full bg-fg/5" />
          </div>
        </li>
      ))}
    </ul>
  );
}

const Row = memo(function Row({
  s,
  selected,
  area,
  onSelect,
}: {
  s: Station;
  selected: boolean;
  area: string | null;
  onSelect: (s: Station) => void;
}) {
  const known = hasKnownPower(s);
  return (
    <li className="row-lazy">
      <button
        type="button"
        onClick={() => onSelect(s)}
        aria-current={selected || undefined}
        className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-fg/5 active:bg-fg/10 ${
          selected ? 'bg-fg/5' : ''
        }`}
      >
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <StatusDot s={s.status} />
            <span className="truncate text-[14px] font-medium">
              {s.name}
              {area && <span className="font-normal text-muted"> · {area}</span>}
            </span>
          </div>
          <PlugPills station={s} />
        </div>
        <div className="mono shrink-0 text-right">
          <div
            className={`text-[15px] font-semibold ${isHighPowerDc(s) ? 'text-sel' : ''} ${known ? '' : 'text-muted'}`}
            title={known ? undefined : 'Power not listed'}
          >
            {formatKw(s.maxKw)}
            <span className="ml-0.5 text-[11px] font-normal text-muted">kW</span>
          </div>
          <div className="text-[12px] text-muted">
            {formatKm(s.distanceKm)}
            <span className="ml-0.5 text-[11px]">km</span>
          </div>
        </div>
      </button>
    </li>
  );
});

export default function StationList({
  stations,
  selectedId,
  onSelect,
  empty,
  loading = false,
}: {
  stations: Station[];
  selectedId: string | null;
  onSelect: (s: Station) => void;
  empty: string;
  /** First load with nothing to show yet: render skeleton rows instead of the empty message. */
  loading?: boolean;
}) {
  const dupes = useMemo(() => duplicateNames(stations), [stations]);
  if (stations.length === 0) {
    return loading ? <StationListSkeleton /> : <p className="px-6 py-10 text-center text-[13px] text-muted">{empty}</p>;
  }
  return (
    <ul className="divide-y divide-hair">
      {stations.map((s) => (
        <Row
          key={s.id}
          s={s}
          selected={s.id === selectedId}
          area={isDuplicateName(dupes, s.name) ? shortArea(s) : null}
          onSelect={onSelect}
        />
      ))}
    </ul>
  );
}
