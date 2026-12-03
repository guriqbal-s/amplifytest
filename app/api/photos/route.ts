import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth/server';
import { addPhoto } from '@/lib/reports';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Records a Cloudinary public_id after a signed upload completes. */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { stationId?: string; publicId?: string } | null;
  const { stationId, publicId } = body ?? {};
  if (
    !stationId ||
    !publicId ||
    !/^[\w:.-]{1,64}$/.test(stationId) ||
    // must live inside this station's signed upload folder
    !publicId.startsWith(`ampatlas/stations/${stationId}/`) ||
    !/^[\w/.-]{1,200}$/.test(publicId)
  ) {
    return NextResponse.json({ error: 'invalid photo' }, { status: 400 });
  }
  const user = await getCurrentUser(); // optional: credit the uploader
  await addPhoto(stationId, publicId, user?.id);
  return NextResponse.json({ ok: true });
}
