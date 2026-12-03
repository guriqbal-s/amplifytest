import { createServerClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { authEnabled, SUPABASE_PUBLIC_URL, SUPABASE_PUBLISHABLE_KEY, type AuthUser } from './config';

/** Per-request Supabase client acting as the signed-in user (reads/writes the auth cookies). */
export async function getServerSupabase(): Promise<SupabaseClient | null> {
  if (!authEnabled) return null;
  const store = await cookies();
  return createServerClient(SUPABASE_PUBLIC_URL, SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Called from a Server Component, where cookies are read-only; middleware refreshes them.
        }
      },
    },
  });
}

/**
 * The signed-in user for this request, or null. Verifies the session JWT (locally when the
 * project uses asymmetric signing keys, otherwise via Supabase Auth), so it can't be forged.
 */
export async function getCurrentUser(): Promise<AuthUser | null> {
  const sb = await getServerSupabase();
  if (!sb) return null;
  try {
    const { data, error } = await sb.auth.getClaims();
    const c = data?.claims;
    if (error || !c?.sub) return null;
    const email = String(c.email ?? '');
    const meta = (c.user_metadata ?? {}) as Record<string, unknown>;
    const name = String(meta.display_name ?? '').trim() || email.split('@')[0];
    return { id: c.sub, email, name };
  } catch {
    return null;
  }
}
