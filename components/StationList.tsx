'use client';

import { PLUG_LABEL, type PlugType, type Station } from '@/lib/types';
import { formatKm } from '@/lib/geo';
import { STATUS_COLOR, STATUS_LABEL } from '@/lib/status';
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
        <span key={p} className="mono rounded-full border px-1.5 py-0.5 text-[10px] text-muted">
          {PLUG_LABEL[p]}
        </span>
      ))}
      {plugs.length > max && <span className="mono text-[10px] text-muted">+{plugs.length - max}</span>}
    </div>
  );
}

export default function StationList({
  stations,
  selectedId,
  onSelect,
  empty,
}: {
  stations: Station[];
  selectedId: string | null;
  onSelect: (s: Station) => void;
  empty: string;
}) {
  if (stations.length === 0) return <p className="px-4 py-8 text-center text-[13px] text-muted">{empty}</p>;
  return (
    <ul className="divide-y divide-hair">
      {stations.map((s) => (
        <li key={s.id}>
          <button
            type="button"
            onClick={() => onSelect(s)}
            className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-fg/5 ${
              s.id === selectedId ? 'bg-fg/5' : ''
            }`}
          >
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex items-center gap-2">
                <StatusDot s={s.status} />
                <span className="truncate text-[13px] font-medium">{s.name}</span>
              </div>
              <PlugPills station={s} />
            </div>
            <div className="mono shrink-0 text-right">
              <div className={`text-[13px] font-semibold ${isHighPowerDc(s) ? 'text-sel' : ''}`}>
                {s.maxKw >= 10 ? Math.round(s.maxKw) : s.maxKw.toFixed(1)}
                <span className="ml-0.5 text-[10px] font-normal text-muted">kW</span>
              </div>
              <div className="text-[11px] text-muted">
                {formatKm(s.distanceKm)}
                <span className="ml-0.5 text-[10px]">km</span>
              </div>
            </div>
          </button>
        </li>
      ))}
    </ul>
  );
}
