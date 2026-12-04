'use client';

import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useBottomSheet } from './useBottomSheet';

const SNAPS = { peek: 0.3, half: 0.58, full: 0.9 };

/** Phone-only station list as a snapping bottom sheet (same feel as the station panel). */
export default function MobileListSheet({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const sheet = useBottomSheet({ initial: 'half', snaps: SNAPS, onDismiss: onClose });
  return (
    <section
      ref={sheet.sheetRef}
      aria-label="Chargers list"
      style={sheet.sheetStyle}
      className="glass-strong fixed inset-x-0 bottom-0 z-30 flex max-h-[62dvh] flex-col rounded-t-3xl pb-[env(safe-area-inset-bottom)] animate-sheet-up md:hidden"
    >
      <div {...sheet.handleProps} className="flex h-6 shrink-0 cursor-grab touch-none items-center justify-center">
        <span className="h-1 w-10 rounded-full bg-fg/25" />
      </div>
      <button type="button" aria-label="Close list" onClick={onClose} className="btn-icon absolute right-3 top-5">
        <X size={17} />
      </button>
      <div style={sheet.contentStyle} className="flex min-h-0 flex-1 flex-col">
        {children}
      </div>
    </section>
  );
}
