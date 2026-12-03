'use client';

import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { authEnabled, SUPABASE_PUBLIC_URL, SUPABASE_PUBLISHABLE_KEY, type AuthUser } from './config';

/*
 * The Supabase browser client (~200 kB). Imported directly only by the account pages;
 * the map page loads it lazily through `useUser` (lib/auth/browser.ts) after first paint.
 */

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
