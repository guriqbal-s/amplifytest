'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

export type Theme = 'dark' | 'light';

export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>('dark');
  useEffect(() => {
    setTheme(document.documentElement.classList.contains('light') ? 'light' : 'dark');
  }, []);
  const toggle = useCallback(() => {
    setTheme((t) => {
      const next: Theme = t === 'dark' ? 'light' : 'dark';
      document.documentElement.classList.remove('dark', 'light');
      document.documentElement.classList.add(next);
      try {
        localStorage.setItem('ampatlas:theme', next);
      } catch {}
      return next;
    });
  }, []);
  return [theme, toggle];
}

export interface Bookmark {
  id: string;
  name: string;
  lat: number;
  lng: number;
  maxKw: number;
}

const KEY = 'ampatlas:bookmarks';

function readLocal(): Bookmark[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]');
  } catch {
    return [];
  }
}
function writeLocal(items: Bookmark[]) {
  try {
    if (items.length) localStorage.setItem(KEY, JSON.stringify(items));
    else localStorage.removeItem(KEY);
  } catch {}
}

/**
 * Bookmarks live in localStorage when signed out. When a user signs in, this device's
 * bookmarks are merged into their account and the account list becomes the source of truth
 * (mirrored locally for instant load). Signing out clears the local copy, so a shared device
 * doesn't keep the previous user's list.
 */
export function useBookmarks(userId: string | null, authReady = true) {
  const [items, setItems] = useState<Bookmark[]>([]);
  const prevUser = useRef<string | null>(null);

  useEffect(() => {
    if (!authReady) {
      setItems(readLocal()); // show this device's bookmarks instantly; account sync follows
      return;
    }
    const was = prevUser.current;
    prevUser.current = userId;

    if (!userId) {
      if (was) writeLocal([]); // just signed out
      setItems(was ? [] : readLocal());
      return;
    }

    let alive = true;
    const local = readLocal();
    setItems(local);
    (async () => {
      try {
        if (local.length && !was) {
          await fetch('/api/bookmarks', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: local }),
          });
        }
        const res = await fetch('/api/bookmarks', { cache: 'no-store' });
        if (!res.ok) return; // e.g. no database: keep the local list
        const { items: remote } = (await res.json()) as { items: Bookmark[] };
        if (!alive) return;
        setItems(remote);
        writeLocal(remote);
      } catch {
        /* offline: keep local */
      }
    })();
    return () => {
      alive = false;
    };
  }, [userId, authReady]);

  const itemsRef = useRef(items);
  itemsRef.current = items;

  const toggle = useCallback(
    (b: Bookmark) => {
      const prev = itemsRef.current;
      const removing = prev.some((x) => x.id === b.id);
      const next = removing ? prev.filter((x) => x.id !== b.id) : [b, ...prev].slice(0, 100);
      itemsRef.current = next;
      setItems(next);
      writeLocal(next);
      if (userId) {
        void fetch(removing ? `/api/bookmarks?id=${encodeURIComponent(b.id)}` : '/api/bookmarks', {
          method: removing ? 'DELETE' : 'POST',
          headers: removing ? undefined : { 'Content-Type': 'application/json' },
          body: removing ? undefined : JSON.stringify({ items: [b] }),
        }).catch(() => {});
      }
    },
    [userId],
  );

  return { items, toggle, has: (id: string) => items.some((x) => x.id === id) };
}

/** Live media query. The server (and first hydration pass) assumes `true`. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const mq = window.matchMedia(query);
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => true);
}
