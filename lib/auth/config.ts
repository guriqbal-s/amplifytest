/**
 * User accounts run on Supabase Auth (email + password). These two values are public by design:
 * the publishable key only allows what Row Level Security permits. The service-role key in
 * lib/supabase.ts stays server-only.
 * Leave either blank and the app runs without accounts (sign-in UI hidden).
 */
export const SUPABASE_PUBLIC_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
export const SUPABASE_PUBLISHABLE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';

export const authEnabled = Boolean(SUPABASE_PUBLIC_URL && SUPABASE_PUBLISHABLE_KEY);

export const MIN_PASSWORD = 8;

export interface AuthUser {
  id: string;
  email: string;
  name: string;
}

/** Only allow same-site relative paths as post-login destinations (no open redirects). */
export function safeNext(next: string | null | undefined, fallback = '/'): string {
  return next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : fallback;
}
