import { after, NextRequest, NextResponse } from 'next/server';
import { alertStationOffline } from '@/lib/alerts';
import { getCurrentUser } from '@/lib/auth/server';
import { addReport, hashIp } from '@/lib/reports';
import type { ReportKind } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const KINDS: ReportKind[] = ['operational', 'busy', 'offline'];

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { stationId?: string; kind?: string } | null;
  if (!body?.stationId || !/^[\w:.-]{1,64}$/.test(body.stationId) || !KINDS.includes(body.kind as ReportKind)) {
    return NextResponse.json({ error: 'invalid report' }, { status: 400 });
  }
  const ip = req.headers.get('x-nf-client-connection-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  const user = await getCurrentUser(); // optional: signed-in reports are credited to the account
  const result = await addReport(body.stationId, body.kind as ReportKind, { ipHash: hashIp(ip), userId: user?.id });
  if (!result.ok) return NextResponse.json({ error: 'You already reported this station recently.' }, { status: 429 });
  if (body.kind === 'offline') {
    // Email people who saved this station, after the response is sent.
    const stationId = body.stationId;
    after(() => alertStationOffline(stationId, user?.id ?? null).catch((e) => console.error('[alerts]', e)));
  }
  return NextResponse.json({ ok: true });
}
