import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth/server';
import { dbDeleteBookmark, dbEnabled, dbListBookmarks, dbUpsertBookmarks, type DbBookmark } from '@/lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ID_RE = /^[\w:.-]{1,64}$/;
const noStore = { 'Cache-Control': 'private, no-store' };

function clean(raw: unknown): DbBookmark | null {
  const b = raw as Partial<DbBookmark> | null;
  if (!b || typeof b.id !== 'string' || !ID_RE.test(b.id)) return null;
  const lat = Number(b.lat);
  const lng = Number(b.lng);
  const maxKw = Number(b.maxKw) || 0;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { id: b.id, name: String(b.name ?? '').slice(0, 200) || b.id, lat, lng, maxKw: Math.min(Math.max(maxKw, 0), 1000) };
}

async function requireUser() {
  if (!dbEnabled()) return { error: NextResponse.json({ error: 'database not configured' }, { status: 503 }) };
  const user = await getCurrentUser();
  if (!user) return { error: NextResponse.json({ error: 'sign in required' }, { status: 401 }) };
  return { user };
}

/** GET: the signed-in user's bookmarks. */
export async function GET() {
  const { user, error } = await requireUser();
  if (error) return error;
  return NextResponse.json({ items: (await dbListBookmarks(user.id)) ?? [] }, { headers: noStore });
}

/** POST { items: Bookmark[] }: add or update (also used to merge this device's bookmarks after sign-in). */
export async function POST(req: NextRequest) {
  const { user, error } = await requireUser();
  if (error) return error;
  const body = (await req.json().catch(() => null)) as { items?: unknown[] } | null;
  const items = (Array.isArray(body?.items) ? body.items : []).slice(0, 100).map(clean).filter((b): b is DbBookmark => b !== null);
  await dbUpsertBookmarks(user.id, items);
  return NextResponse.json({ ok: true, saved: items.length }, { headers: noStore });
}

/** DELETE ?id=<stationId> */
export async function DELETE(req: NextRequest) {
  const { user, error } = await requireUser();
  if (error) return error;
  const id = req.nextUrl.searchParams.get('id') ?? '';
  if (!ID_RE.test(id)) return NextResponse.json({ error: 'invalid id' }, { status: 400 });
  await dbDeleteBookmark(user.id, id);
  return NextResponse.json({ ok: true }, { headers: noStore });
}
