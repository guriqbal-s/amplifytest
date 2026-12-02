'use client';

import { useCallback, useEffect, useState } from 'react';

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

export function useBookmarks() {
  const [items, setItems] = useState<Bookmark[]>([]);
  useEffect(() => {
    try {
      setItems(JSON.parse(localStorage.getItem(KEY) ?? '[]'));
    } catch {}
  }, []);
  const toggle = useCallback((b: Bookmark) => {
    setItems((prev) => {
      const next = prev.some((x) => x.id === b.id) ? prev.filter((x) => x.id !== b.id) : [b, ...prev].slice(0, 100);
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);
  return { items, toggle, has: (id: string) => items.some((x) => x.id === id) };
}
