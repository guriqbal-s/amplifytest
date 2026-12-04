'use client';

import { Bookmark, BookmarkCheck, Camera, Check, Navigation, Share2, X } from 'lucide-react';
import { CldImage, CldUploadWidget } from 'next-cloudinary';
import { useEffect, useState } from 'react';
import { formatKw } from '@/lib/format';
import { PLUG_LABEL, type ReportKind, type Station } from '@/lib/types';
import { STATUS_COLOR, STATUS_LABEL } from '@/lib/status';
import AmenitiesPanel from './AmenitiesPanel';
import ConditionsPanel from './ConditionsPanel';
import { useBottomSheet } from './useBottomSheet';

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
  { kind: 'operational', label: 'Working', color: 'var(--st-ok)' },
  { kind: 'busy', label: 'Busy', color: 'var(--st-busy)' },
  { kind: 'offline', label: 'Offline', color: 'var(--st-off)' },
];

function timeAgo(iso?: string | null) {
  if (!iso) return null;
  const m = Math.max(1, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

function Stat({ label, value, unit, title }: { label: string; value: string; unit: string; title?: string }) {
  return (
    <div className="px-3 text-center" title={title}>
      <dt className="text-[12px] text-muted">{label}</dt>
      <dd className="mono text-[18px] font-semibold">
        {value}
        {unit && <span className="ml-1 text-[12px] font-normal text-muted">{unit}</span>}
      </dd>
    </div>
  );
}

export default function StationDrawer({ station: s, userLocation, bookmarked, onToggleBookmark, onClose, onChanged, onNotice, shareUrl }: Props) {
  const [route, setRoute] = useState<{ distanceKm: number; durationMin: number; estimated: boolean } | null>(null);
  const [pending, setPending] = useState<ReportKind | null>(null);
  const [sent, setSent] = useState<ReportKind | null>(null); // optimistic "✓" on the tapped button
  const sheet = useBottomSheet({ initial: 'half', onDismiss: onClose });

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
      ref={sheet.sheetRef}
      role="dialog"
      aria-label={`${s.name} details`}
      style={sheet.sheetStyle}
      className="glass-strong fixed inset-x-0 bottom-0 z-40 flex max-h-[82dvh] flex-col rounded-t-3xl animate-sheet-up md:inset-y-3 md:bottom-3 md:left-auto md:right-3 md:max-h-none md:w-[400px] md:rounded-3xl md:animate-slide-in"
    >
      {/* mobile grab handle: drag to resize (peek / half / full), flick down to dismiss, tap to step */}
      <div {...sheet.handleProps} className="flex h-7 shrink-0 cursor-grab touch-none items-center justify-center active:cursor-grabbing md:hidden">
        <span className="h-1 w-10 rounded-full bg-fg/25" />
      </div>

      <div
        style={sheet.contentStyle}
        className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-1 md:pt-5"
      >
        <header className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <h2 className="text-balance text-[20px] font-semibold leading-tight tracking-tight">{s.name}</h2>
              <p className="text-[13px] text-muted">{[s.operator, s.address].filter(Boolean).join(' · ') || 'Independent charger'}</p>
              <p className="flex items-center gap-2 pt-1 text-[13px]">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: STATUS_COLOR[s.status] }} />
                {STATUS_LABEL[s.status]}
              </p>
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="btn-icon -mr-1.5">
              <X size={17} />
            </button>
          </div>

          <div className="flex gap-2">
            <a
              href={primary}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-fg text-[15px] font-semibold text-bg transition-opacity hover:opacity-90"
            >
              <Navigation size={17} aria-hidden /> Navigate
            </a>
            <button
              type="button"
              onClick={onToggleBookmark}
              aria-pressed={bookmarked}
              aria-label={bookmarked ? 'Remove from saved' : 'Save'}
              title={bookmarked ? 'Saved' : 'Save'}
              className="btn-icon !h-12 !w-12"
            >
              {bookmarked ? <BookmarkCheck size={19} className="text-sel" /> : <Bookmark size={19} />}
            </button>
            <button type="button" onClick={share} aria-label="Share this charger" title="Share" className="btn-icon !h-12 !w-12">
              <Share2 size={18} />
            </button>
          </div>

          <dl className="grid grid-cols-3 divide-x divide-hair rounded-2xl border py-3">
            <Stat label="Max power" value={formatKw(s.maxKw)} unit="kW" />
            <Stat label="Distance" value={route ? String(route.distanceKm) : '—'} unit={route ? 'km' : ''} />
            <Stat
              label="Drive time"
              value={route ? `${route.estimated ? '~' : ''}${route.durationMin}` : '—'}
              unit={route ? 'min' : ''}
              title={route?.estimated ? 'Estimated (routing server unreachable)' : undefined}
            />
          </dl>
          {!userLocation && <p className="!mt-2 text-[12px] text-muted">Turn on your location to see distance and drive time.</p>}
        </header>

        {/* Connector matrix */}
        <section aria-label="Connectors">
          <h3 className="label mb-2">Connectors</h3>
          {s.connectors.length === 0 ? (
            <p className="text-[12px] text-muted">No connector data for this station yet.</p>
          ) : (
            <table className="mono w-full text-left text-[13px]">
              <thead className="font-sans text-[12px] text-muted">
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
                    <td className="py-2.5 font-sans">
                      {PLUG_LABEL[c.plug]}
                      {!PLUG_LABEL[c.plug].includes(c.current) && <span className="ml-1.5 text-[11px] text-muted">{c.current}</span>}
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
            <h3 className="label">Is it working?</h3>
            <span className="text-[12px] text-muted">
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
                className={`btn-ghost !h-11 !gap-2 !px-1 ${
                  sent === r.kind ? '!bg-fg/10 !opacity-100' : ''
                }`}
              >
                {sent === r.kind ? (
                  <Check size={14} aria-hidden />
                ) : (
                  <span className="h-2 w-2 rounded-full" style={{ background: r.color }} />
                )}
                {sent === r.kind ? 'Reported' : r.label}
              </button>
            ))}
          </div>

          {CLOUD && (
            <div className="no-scrollbar flex gap-2 overflow-x-auto pt-1">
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
                    className="flex h-20 w-20 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-dashed text-[11px] text-muted hover:text-fg"
                  >
                    <Camera size={16} />
                    Add photo
                  </button>
                )}
              </CldUploadWidget>
              {s.photos.map((p) => (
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
            </div>
          )}
        </section>

        <AmenitiesPanel lat={s.lat} lng={s.lng} />

        <ConditionsPanel lat={s.lat} lng={s.lng} from={userLocation} />

        <p className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t pt-3 text-[12px] text-muted">
          <span className="mono">
            {s.lat.toFixed(5)}, {s.lng.toFixed(5)}
          </span>
          <a href={secondary} target="_blank" rel="noopener noreferrer" className="py-2 underline underline-offset-4 hover:text-fg">
            Open in {isApple ? 'Google Maps' : 'Apple Maps'}
          </a>
        </p>
      </div>
    </aside>
  );
}
