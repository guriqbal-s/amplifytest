'use client';

import { FILTERS, type FilterKey } from '@/lib/types';

export default function FilterStrip({ value, onChange }: { value: FilterKey; onChange: (f: FilterKey) => void }) {
  return (
    <div
      role="tablist"
      aria-label="Charger filters"
      className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 py-0.5"
    >
      {FILTERS.map((f) => {
        const active = f.key === value;
        return (
          <button
            key={f.key}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(f.key)}
            className={`glass mono h-8 shrink-0 rounded-full px-3 text-[11px] transition-colors ${
              active ? '!border-sel !text-sel' : 'text-muted hover:text-fg'
            }`}
          >
            {f.label}
          </button>
        );
      })}
    </div>
  );
}
