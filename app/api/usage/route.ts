import { NextRequest, NextResponse } from 'next/server';
import { FREE_CAP, GOOGLE_SKUS, SOFT_CAP, googleKeyConfigured, readCounts, reserve, type GoogleSku } from '@/lib/usage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Read current monthly Google SKU counters. */
export async function GET() {
  return NextResponse.json(
    { googleEnabled: googleKeyConfigured(), freeCap: FREE_CAP, softCap: SOFT_CAP, counts: await readCounts() },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

/** Reserve one Google Maps JS map load. Client falls back to Leaflet when `allowed` is false. */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { sku?: string };
  const sku = body.sku as GoogleSku;
  if (sku !== 'maps_dynamic' || !GOOGLE_SKUS.includes(sku)) {
    return NextResponse.json({ error: 'unsupported sku' }, { status: 400 });
  }
  const gate = await reserve(sku);
  return NextResponse.json(gate, { headers: { 'Cache-Control': 'no-store' } });
}
