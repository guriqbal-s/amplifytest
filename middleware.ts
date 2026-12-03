import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { authEnabled, SUPABASE_PUBLIC_URL, SUPABASE_PUBLISHABLE_KEY } from '@/lib/auth/config';

/** Refreshes the Supabase session cookie on page loads and account API calls, so users stay signed in. */
export async function middleware(request: NextRequest) {
  if (!authEnabled) return NextResponse.next();
  let response = NextResponse.next({ request });
  const sb = createServerClient(SUPABASE_PUBLIC_URL, SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list, headers) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
        for (const [k, v] of Object.entries(headers ?? {})) response.headers.set(k, v);
      },
    },
  });
  await sb.auth.getClaims();
  return response;
}

export const config = {
  // Skip static files and the high-traffic public map APIs, which don't need a session.
  matcher: [
    '/((?!_next/static|_next/image|favicon|sw\\.js|manifest\\.webmanifest|offline|api/health|api/stations|api/geocode|api/route|api/amenities|api/conditions|api/usage|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
};
