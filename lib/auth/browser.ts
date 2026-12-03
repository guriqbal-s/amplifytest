'use client';

import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { authEnabled, SUPABASE_PUBLIC_URL, SUPABASE_PUBLISHABLE_KEY, type AuthUser } from './config';

let client: SupabaseClient | null = null;

/** Browser Supabase client (session kept in cookies so the server sees it too). Null when accounts are off. */
export function getBrowserSupabase(): SupabaseClient | null {
  if (!authEnabled) return null;
  client ??= createBrowserClient(SUPABASE_PUBLIC_URL, SUPABASE_PUBLISHABLE_KEY);
  return client;
}

export function toAuthUser(u: User | null | undefined): AuthUser | null {
  if (!u) return null;
  const email = u.email ?? '';
  const name = String(u.user_metadata?.display_name ?? '').trim() || email.split('@')[0];
  return { id: u.id, email, name };
}

/** Current signed-in user, kept live across sign-in / sign-out / token refresh. */
export function useUser() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [ready, setReady] = useState(!authEnabled);
  useEffect(() => {
    const sb = getBrowserSupabase();
    if (!sb) return;
    let alive = true;
    sb.auth.getSession().then(({ data }) => {
      if (!alive) return;
      setUser(toAuthUser(data.session?.user));
      setReady(true);
    });
    const { data } = sb.auth.onAuthStateChange((_event, session) => setUser(toAuthUser(session?.user)));
    return () => {
      alive = false;
      data.subscription.unsubscribe();
    };
  }, []);
  return { user, ready, enabled: authEnabled };
}
