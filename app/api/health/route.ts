import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/** Liveness probe for Docker/load balancers. No external calls, so it stays cheap and local. */
export function GET() {
  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}
