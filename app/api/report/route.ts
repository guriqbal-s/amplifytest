import { NextRequest, NextResponse } from 'next/server';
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
  const result = await addReport(body.stationId, body.kind as ReportKind, hashIp(ip));
  if (!result.ok) return NextResponse.json({ error: 'You already reported this station recently.' }, { status: 429 });
  return NextResponse.json({ ok: true });
}
