'use client';

import { useEffect, useState } from 'react';
import { authEnabled, type AuthUser } from './config';

/** Run after the page is idle so the auth library never competes with first paint. */
function whenIdle(fn: () => void): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(fn, { timeout: 2500 });
    return () => window.cancelIdleCallback(id);
  }
  const t = setTimeout(fn, 600);
  return () => clearTimeout(t);
}

/**
 * Current signed-in user, kept live across sign-in / sign-out / token refresh.
 * Loads the Supabase client lazily (separate chunk, after idle), so the map page
 * doesn't pay ~200 kB of JavaScript before it becomes interactive.
 */
export function useUser() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [ready, setReady] = useState(!authEnabled);
  useEffect(() => {
    if (!authEnabled) return;
    let alive = true;
    let unsubscribe: (() => void) | undefined;
    const cancel = whenIdle(async () => {
      const { getBrowserSupabase, toAuthUser } = await import('./client');
      const sb = getBrowserSupabase();
      if (!sb || !alive) return;
      const { data } = await sb.auth.getSession();
      if (!alive) return;
      setUser(toAuthUser(data.session?.user));
      setReady(true);
      const sub = sb.auth.onAuthStateChange((_event, session) => setUser(toAuthUser(session?.user)));
      unsubscribe = () => sub.data.subscription.unsubscribe();
    });
    return () => {
      alive = false;
      cancel();
      unsubscribe?.();
    };
  }, []);
  return { user, ready, enabled: authEnabled };
}
