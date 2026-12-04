'use client';

import { memo } from 'react';
import { FILTERS, type FilterKey } from '@/lib/types';

/** Bleeds to the screen edges on phones, so a cut-off chip shows there is more to scroll. */
function FilterStrip({ value, onChange }: { value: FilterKey; onChange: (f: FilterKey) => void }) {
  return (
    <div role="group" aria-label="Charger filters" className="no-scrollbar -mx-3 flex gap-1.5 overflow-x-auto px-3 py-0.5">
      {FILTERS.map((f) => {
        const active = f.key === value;
        return (
          <button
            key={f.key}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(f.key)}
            className={`h-9 shrink-0 rounded-full border px-3.5 text-[13px] transition-colors ${
              active ? 'border-sel bg-sel font-medium text-bg' : 'bg-[var(--surface)] text-fg hover:bg-[var(--surface-2)]'
            }`}
          >
            {f.label}
          </button>
        );
      })}
    </div>
  );
}

export default memo(FilterStrip);
