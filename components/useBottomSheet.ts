'use client';

import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';

/**
 * Native-feeling bottom sheet for phones: three snap heights, finger-tracking drag (written straight
 * to the DOM, no React re-render per frame), velocity-aware release, flick-down to dismiss, and a
 * spring-like settle. Desktop (≥ md) is untouched: the hook returns no styles there.
 */
export type Snap = 'peek' | 'half' | 'full';
const ORDER: Snap[] = ['peek', 'half', 'full'];
const DEFAULT_SNAPS: Record<Snap, number> = { peek: 0.36, half: 0.62, full: 0.92 };

const EASE = 'transform 360ms cubic-bezier(0.22, 1, 0.36, 1)';
const MOBILE = '(max-width: 767px)';

export function useBottomSheet({
  snaps = DEFAULT_SNAPS,
  initial = 'half',
  onDismiss,
}: {
  snaps?: Record<Snap, number>; // fraction of viewport height visible at each snap
  initial?: Snap;
  onDismiss?: () => void;
}) {
  const [mobile, setMobile] = useState(false);
  const [snap, setSnap] = useState<Snap>(initial);
  const [vh, setVh] = useState(800);
  const [entered, setEntered] = useState(false); // first frame sits below the screen, then slides up
  const sheetRef = useRef<HTMLElement | null>(null);
  const drag = useRef<{ y0: number; t0: number; base: number; samples: { y: number; t: number }[]; moved: boolean } | null>(null);
  const reduce = useRef(false);

  useLayoutEffect(() => {
    const mq = window.matchMedia(MOBILE);
    const rm = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => {
      setMobile(mq.matches);
      setVh(window.visualViewport?.height ?? window.innerHeight);
      reduce.current = rm.matches;
    };
    sync();
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => setEntered(true)));
    mq.addEventListener('change', sync);
    window.addEventListener('resize', sync);
    return () => {
      cancelAnimationFrame(raf);
      mq.removeEventListener('change', sync);
      window.removeEventListener('resize', sync);
    };
  }, []);

  const H = Math.round(vh * snaps.full); // sheet's own height (it's always "full", we slide it)
  const offsetFor = useCallback((s: Snap) => Math.round(H - vh * snaps[s]), [H, vh, snaps]);

  const onPointerDown = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      if (!mobile || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const el = sheetRef.current;
      if (!el) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      el.style.transition = 'none';
      drag.current = { y0: e.clientY, t0: e.timeStamp, base: offsetFor(snap), samples: [{ y: e.clientY, t: e.timeStamp }], moved: false };
    },
    [mobile, offsetFor, snap],
  );

  const onPointerMove = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      const d = drag.current;
      const el = sheetRef.current;
      if (!d || !el) return;
      const dy = e.clientY - d.y0;
      if (Math.abs(dy) > 4) d.moved = true;
      let y = d.base + dy;
      if (y < 0) y = y / 3; // rubber-band above full height
      el.style.transform = `translate3d(0, ${y}px, 0)`;
      d.samples.push({ y: e.clientY, t: e.timeStamp });
      if (d.samples.length > 6) d.samples.shift();
    },
    [],
  );

  const onPointerUp = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      const d = drag.current;
      drag.current = null;
      if (!d) return;
      if (!d.moved) {
        // A tap on the handle steps up (and wraps back down from full).
        const i = ORDER.indexOf(snap);
        setSnap(ORDER[(i + 1) % ORDER.length]);
        return;
      }
      const first = d.samples[0];
      const v = (e.clientY - first.y) / Math.max(1, e.timeStamp - first.t); // px/ms, + = down
      const y = d.base + (e.clientY - d.y0);
      const projected = y + v * 220; // where a flick "would" land
      const peekOffset = offsetFor('peek');
      if (onDismiss && (projected > peekOffset + 90 || (v > 1.1 && snap === 'peek'))) {
        const el = sheetRef.current;
        if (el) {
          el.style.transition = reduce.current ? 'none' : 'transform 240ms cubic-bezier(0.4, 0, 1, 1)';
          el.style.transform = `translate3d(0, ${H}px, 0)`;
        }
        setTimeout(onDismiss, reduce.current ? 0 : 200);
        return;
      }
      const best = ORDER.reduce((a, b) => (Math.abs(offsetFor(b) - projected) < Math.abs(offsetFor(a) - projected) ? b : a));
      const el = sheetRef.current;
      if (best === snap && el) {
        el.style.transition = reduce.current ? 'none' : EASE;
        el.style.transform = `translate3d(0, ${offsetFor(best)}px, 0)`;
      }
      setSnap(best);
    },
    [H, offsetFor, onDismiss, snap],
  );

  /** Styles for the sheet element (mobile only): fixed full height, slid down to the snap. */
  const sheetStyle: CSSProperties | undefined = mobile
    ? {
        height: H,
        maxHeight: 'none',
        transform: `translate3d(0, ${entered ? offsetFor(snap) : H}px, 0)`,
        transition: reduce.current ? 'none' : EASE, // React re-applies this on each snap change → animated settle
        willChange: 'transform',
        animation: 'none', // the slide-in keyframes would fight the snap transform
      }
    : undefined;

  /** The scroll area must end at the visible edge, or its last items would sit off-screen. */
  const contentStyle: CSSProperties | undefined = mobile ? { paddingBottom: Math.max(0, offsetFor(snap)) + 20 } : undefined;

  const handleProps = {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel: onPointerUp,
    role: 'button' as const,
    tabIndex: 0,
    'aria-label': 'Resize panel',
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'ArrowUp') setSnap((s) => ORDER[Math.min(2, ORDER.indexOf(s) + 1)]);
      if (e.key === 'ArrowDown') setSnap((s) => ORDER[Math.max(0, ORDER.indexOf(s) - 1)]);
    },
  };

  return { mobile, snap, setSnap, sheetRef, sheetStyle, contentStyle, handleProps };
}
