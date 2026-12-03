import type { EmailOtpType } from '@supabase/supabase-js';
import { NextResponse, type NextRequest } from 'next/server';
import { safeNext } from '@/lib/auth/config';
import { getServerSupabase } from '@/lib/auth/server';

export const dynamic = 'force-dynamic';

/** Public origin, honouring a reverse proxy (Caddy/Nginx/ALB on EC2) in front of the container. */
function publicOrigin(req: NextRequest): string {
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  if (!host) return req.nextUrl.origin;
  const proto =
    req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ??
    (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ? 'http' : 'https');
  return `${proto}://${host}`;
}

/**
 * Landing point for links in Supabase emails (confirm signup, reset password).
 * Handles both the PKCE `?code=` flow and the `?token_hash=&type=` template flow.
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const origin = publicOrigin(req);
  const next = safeNext(sp.get('next'));
  const fail = (msg: string) => NextResponse.redirect(`${origin}/login?error=${encodeURIComponent(msg)}`);

  const sb = await getServerSupabase();
  if (!sb) return fail('Accounts are not enabled on this server.');

  const code = sp.get('code');
  const tokenHash = sp.get('token_hash');
  const type = sp.get('type') as EmailOtpType | null;

  if (code) {
    const { error } = await sb.auth.exchangeCodeForSession(code);
    if (error) return fail('That link has expired or was already used. Please try again.');
  } else if (tokenHash && type) {
    const { error } = await sb.auth.verifyOtp({ type, token_hash: tokenHash });
    if (error) return fail('That link has expired or was already used. Please try again.');
  } else {
    return fail(sp.get('error_description') ?? 'Invalid sign-in link.');
  }
  return NextResponse.redirect(`${origin}${next}`);
}
