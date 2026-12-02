import { NextRequest, NextResponse } from 'next/server';
import { v2 as cloudinary } from 'cloudinary';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const FOLDER_RE = /^ampatlas\/stations\/[A-Za-z0-9._-]{1,64}$/;

/**
 * Signs Cloudinary upload params for next-cloudinary's <CldUploadWidget signatureEndpoint=...>.
 * The API secret never leaves the server, and uploads are pinned to the stations folder.
 */
export async function POST(req: NextRequest) {
  const secret = process.env.CLOUDINARY_API_SECRET;
  if (!secret || !process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME) {
    return NextResponse.json({ error: 'Cloudinary is not configured' }, { status: 503 });
  }
  const body = (await req.json().catch(() => null)) as { paramsToSign?: Record<string, unknown> } | null;
  const params = body?.paramsToSign;
  if (!params || typeof params.folder !== 'string' || !FOLDER_RE.test(params.folder)) {
    return NextResponse.json({ error: 'invalid upload folder' }, { status: 400 });
  }
  // Never sign a preset/transformation the client invented.
  if ('upload_preset' in params || 'eager' in params || 'transformation' in params) {
    return NextResponse.json({ error: 'unsupported params' }, { status: 400 });
  }
  const signature = cloudinary.utils.api_sign_request(params as Record<string, string>, secret);
  return NextResponse.json({ signature });
}
