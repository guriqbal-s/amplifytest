'use client';

import { Bookmark, BookmarkCheck, Camera, Check, Navigation, Share2, X } from 'lucide-react';
import { CldImage, CldUploadWidget } from 'next-cloudinary';
import { useEffect, useRef, useState } from 'react';
import { formatKw } from '@/lib/format';
import { PLUG_LABEL, type ReportKind, type Station } from '@/lib/types';
import { STATUS_COLOR, STATUS_LABEL } from '@/lib/status';
import AmenitiesPanel from './AmenitiesPanel';
import ConditionsPanel from './ConditionsPanel';

interface Props {
  station: Station;
  userLocation: { lat: number; lng: number } | null;
  bookmarked: boolean;
  onToggleBookmark: () => void;
  onClose: () => void;
  onChanged: (patch?: Partial<Station>) => void;
  onNotice: (m: string) => void;
  /** Shareable link to this station (also what the address bar shows while it's open). */
  shareUrl: string;
}

const CLOUD = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;

const REPORTS: { kind: ReportKind; label: string; color: string }[] = [
  { kind: 'operational', label: 'Verify Operational', color: 'var(--st-ok)' },
  { kind: 'busy', label: 'Report Busy', color: 'var(--st-busy)' },
  { kind: 'offline', label: 'Report Offline', color: 'var(--st-off)' },
];

function timeAgo(iso?: string | null) {
  if (!iso) return null;
  const m = Math.max(1, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

export default function StationDrawer({ station: s, userLocation, bookmarked, onToggleBookmark, onClose, onChanged, onNotice, shareUrl }: Props) {
  const [route, setRoute] = useState<{ distanceKm: number; durationMin: number; estimated: boolean } | null>(null);
  const [pending, setPending] = useState<ReportKind | null>(null);
  const [sent, setSent] = useState<ReportKind | null>(null); // optimistic "✓" on the tapped button
  const [dragY, setDragY] = useState(0);
  const drag = useRef<{ startY: number } | null>(null);

  useEffect(() => {
    setRoute(null);
    if (!userLocation) return;
    const ctrl = new AbortController();
    fetch(`/api/route?from=${userLocation.lat},${userLocation.lng}&to=${s.lat},${s.lng}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j && setRoute(j))
      .catch(() => {});
    return () => ctrl.abort();
  }, [s.id, s.lat, s.lng, userLocation]);

  /** Optimistic: the button confirms instantly (with a tiny haptic tick); rolled back if the server refuses. */
  async function report(kind: ReportKind) {
    setPending(kind);
    setSent(kind);
    navigator.vibrate?.(12);
    onNotice('Thanks — report recorded.');
    try {
      const res = await fetch('/api/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stationId: s.id, kind }),
      });
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setSent(null);
        onNotice(j.error ?? 'Could not submit report.');
      } else {
        onChanged({
          status: kind,
          verified: kind === 'operational',
          lastVerifiedAt: kind === 'operational' ? new Date().toISOString() : s.lastVerifiedAt,
        });
      }
    } catch {
      setSent(null);
      onNotice('Network error — report not sent. Try again.');
    } finally {
      setPending(null);
    }
  }

  async function share() {
    const data = { title: `${s.name} — AmpAtlas`, text: `EV charger: ${s.name}`, url: shareUrl };
    try {
      if (navigator.share) return void (await navigator.share(data));
      await navigator.clipboard.writeText(shareUrl);
      onNotice('Link copied.');
    } catch (e) {
      if ((e as Error).name !== 'AbortError') onNotice('Could not share this link.');
    }
  }

  async function savePhoto(publicId: string) {
    const res = await fetch('/api/photos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stationId: s.id, publicId }),
    });
    if (res.ok) {
      onNotice('Photo added.');
      onChanged({ photos: [{ publicId }, ...s.photos] });
    } else onNotice('Photo uploaded but could not be saved.');
  }

  const isApple = typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document;
  const google = `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}`;
  const apple = `https://maps.apple.com/?daddr=${s.lat},${s.lng}&dirflg=d`;
  const [primary, secondary] = isApple ? [apple, google] : [google, apple];

  const lastVerified = timeAgo(s.lastVerifiedAt);

  return (
    <aside
      role="dialog"
      aria-label={`${s.name} details`}
      style={dragY ? { transform: `translateY(${dragY}px)`, transition: 'none' } : undefined}
      className="glass-strong fixed inset-x-0 bottom-0 z-40 flex max-h-[82dvh] flex-col rounded-t-3xl animate-sheet-up md:inset-y-3 md:bottom-3 md:left-auto md:right-3 md:max-h-none md:w-[400px] md:rounded-3xl md:animate-slide-in"
    >
      {/* mobile grab handle: drag down to dismiss */}
      <div
        className="flex h-6 shrink-0 cursor-grab touch-none items-center justify-center md:hidden"
        onPointerDown={(e) => {
          drag.current = { startY: e.clientY };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => drag.current && setDragY(Math.max(0, e.clientY - drag.current.startY))}
        onPointerUp={() => {
          if (dragY > 110) onClose();
          setDragY(0);
          drag.current = null;
        }}
      >
        <span className="h-1 w-10 rounded-full bg-fg/20" />
      </div>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-1 md:pt-5">
        {/* Header */}
        <header className="space-y-2">
          <div className="flex items-start justify-between gap-3">
            <span className="mono rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-wider text-muted">
              {s.operator ?? 'Independent'}
            </span>
            <div className="flex shrink-0 gap-1.5">
              <button type="button" onClick={share} aria-label="Share this charger" title="Share" className="btn-ghost !h-8 !w-8 !px-0">
                <Share2 size={14} />
              </button>
              <button type="button" onClick={onClose} aria-label="Close" className="btn-ghost !h-8 !w-8 !px-0">
                <X size={15} />
              </button>
            </div>
          </div>
          <h2 className="text-[20px] font-semibold leading-tight tracking-tight">{s.name}</h2>
          {s.address && <p className="text-[12px] text-muted">{s.address}</p>}
          <div className="flex items-center justify-between">
            <span className="mono text-[11px] text-muted">
              {s.lat.toFixed(5)}, {s.lng.toFixed(5)}
            </span>
            <span className="inline-flex items-center gap-1.5 text-[12px]">
              <span className="h-2 w-2 rounded-full" style={{ background: STATUS_COLOR[s.status] }} />
              {STATUS_LABEL[s.status]}
            </span>
          </div>
          <div className="mono flex gap-4 border-t pt-3 text-[11px] text-muted">
            <span>
              <span className="label block">Max</span>
              <span className="text-[15px] text-fg">{formatKw(s.maxKw)}</span> kW
            </span>
            <span>
              <span className="label block">Drive</span>
              <span className="text-[15px] text-fg">{route ? route.distanceKm : s.distanceKm ?? '—'}</span> km
            </span>
            <span>
              <span className="label block">ETA</span>
              <span className="text-[15px] text-fg">{route ? route.durationMin : '—'}</span> min
              {route?.estimated && <span title="Estimated (routing server unreachable)"> ~</span>}
            </span>
          </div>
        </header>

        <ConditionsPanel lat={s.lat} lng={s.lng} from={userLocation} />

        {/* Connector matrix */}
        <section aria-label="Connectors">
          <h3 className="label mb-2">Connector matrix</h3>
          {s.connectors.length === 0 ? (
            <p className="text-[12px] text-muted">No connector data for this station yet.</p>
          ) : (
            <table className="mono w-full text-left text-[12px]">
              <thead className="text-[10px] uppercase tracking-wider text-muted">
                <tr>
                  <th className="pb-1.5 font-normal">Plug</th>
                  <th className="pb-1.5 text-right font-normal">kW</th>
                  <th className="pb-1.5 text-right font-normal">Bays</th>
                  <th className="pb-1.5 text-right font-normal">₹/kWh</th>
                </tr>
              </thead>
              <tbody>
                {s.connectors.map((c, i) => (
                  <tr key={i} className="border-t">
                    <td className="py-2 font-sans text-[12px]">
                      {PLUG_LABEL[c.plug]} <span className="text-[10px] text-muted">{c.current}</span>
                    </td>
                    <td className={`py-2 text-right ${c.current === 'DC' && c.powerKw >= 50 ? 'text-sel' : ''}`}>{formatKw(c.powerKw)}</td>
                    <td className="py-2 text-right">{c.bays}</td>
                    <td className="py-2 text-right">{c.tariffInrPerKwh != null ? c.tariffInrPerKwh.toFixed(1) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        {/* Crowdsourced verification */}
        <section aria-label="Verification" className="space-y-2">
          <div className="flex items-baseline justify-between">
            <h3 className="label">Community check</h3>
            <span className="mono text-[10px] text-muted">
              {s.verified ? `Verified ${lastVerified ?? ''}` : 'Not verified in 72 h'}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {REPORTS.map((r) => (
              <button
                key={r.kind}
                type="button"
                disabled={pending !== null || sent !== null}
                onClick={() => report(r.kind)}
                aria-pressed={sent === r.kind}
                className={`btn-ghost !h-auto flex-col !gap-1 !rounded-xl !px-1 !py-2 text-center text-[11px] leading-tight transition-colors duration-150 ${
                  sent === r.kind ? '!bg-fg/10 !opacity-100' : ''
                }`}
              >
                {sent === r.kind ? (
                  <Check size={12} aria-hidden />
                ) : (
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: r.color }} />
                )}
                {sent === r.kind ? 'Reported' : r.label}
              </button>
            ))}
          </div>

          <div className="no-scrollbar flex gap-2 overflow-x-auto pt-1">
            {CLOUD && (
              <CldUploadWidget
                signatureEndpoint="/api/cloudinary/sign"
                options={{
                  folder: `ampatlas/stations/${s.id}`,
                  sources: ['local', 'camera'],
                  multiple: false,
                  maxFileSize: 6_000_000,
                  clientAllowedFormats: ['jpg', 'jpeg', 'png', 'webp', 'heic'],
                }}
                onSuccess={(res) => {
                  const info = res.info;
                  if (info && typeof info !== 'string') void savePhoto(info.public_id);
                }}
              >
                {({ open }) => (
                  <button
                    type="button"
                    onClick={() => open()}
                    className="flex h-20 w-20 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-dashed text-[10px] text-muted hover:text-fg"
                  >
                    <Camera size={16} />
                    Add photo
                  </button>
                )}
              </CldUploadWidget>
            )}
            {CLOUD &&
              s.photos.map((p) => (
                <CldImage
                  key={p.publicId}
                  src={p.publicId}
                  width={160}
                  height={160}
                  crop="fill"
                  gravity="auto"
                  alt={`Photo of ${s.name}`}
                  className="h-20 w-20 shrink-0 rounded-xl border object-cover"
                />
              ))}
            {!CLOUD && <p className="text-[11px] text-muted">Photo verification needs Cloudinary keys (see README).</p>}
          </div>
        </section>

        <AmenitiesPanel lat={s.lat} lng={s.lng} />

        {/* CTAs */}
        <div className="space-y-2 pt-1">
          <a
            href={primary}
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-12 items-center justify-center gap-2 rounded-full bg-fg text-[14px] font-semibold text-bg transition-opacity hover:opacity-90"
          >
            <Navigation size={16} /> Launch Navigation
          </a>
          <div className="flex gap-2">
            <button type="button" onClick={onToggleBookmark} className="btn-ghost h-10 flex-1" aria-pressed={bookmarked}>
              {bookmarked ? <BookmarkCheck size={15} className="text-sel" /> : <Bookmark size={15} />}
              {bookmarked ? 'Bookmarked' : 'Bookmark'}
            </button>
            <a href={secondary} target="_blank" rel="noopener noreferrer" className="btn-ghost h-10 flex-1">
              {isApple ? 'Google Maps' : 'Apple Maps'}
            </a>
          </div>
        </div>
      </div>
    </aside>
  );
}
