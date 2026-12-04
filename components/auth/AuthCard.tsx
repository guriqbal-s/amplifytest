import Link from 'next/link';
import type { InputHTMLAttributes, ReactNode } from 'react';

/** Centered card used by every account page. The body is overflow-hidden for the map, so this scrolls itself. */
export function AuthCard({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="fixed inset-0 overflow-y-auto bg-bg">
      <div className="mx-auto flex min-h-full w-full max-w-sm flex-col justify-center px-5 py-10">
        <Link href="/" className="mb-8 flex items-center gap-2 self-start">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/favicon.svg" alt="" width={28} height={28} />
          <span className="text-[17px] font-semibold tracking-tight">AmpAtlas</span>
        </Link>
        <div className="glass-strong rounded-3xl p-6">
          <h1 className="text-[20px] font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-1 text-[13px] text-muted">{subtitle}</p>}
          <div className="mt-5">{children}</div>
        </div>
        {footer && <div className="mt-5 text-center text-[13px] text-muted">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, ...input }: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block">
      <span className="label mb-1.5 block">{label}</span>
      <input
        {...input}
        className="h-11 w-full rounded-xl border bg-transparent px-3 text-[14px] outline-none transition-colors placeholder:text-muted focus:border-fg/60"
      />
    </label>
  );
}

export function SubmitButton({ busy, children }: { busy?: boolean; children: ReactNode }) {
  return (
    <button
      type="submit"
      disabled={busy}
      className="h-11 w-full rounded-full bg-fg text-[14px] font-medium text-bg transition-opacity disabled:opacity-60"
    >
      {busy ? 'Please wait…' : children}
    </button>
  );
}

export function FormMessage({ kind, children }: { kind: 'error' | 'ok'; children: ReactNode }) {
  return (
    <p role={kind === 'error' ? 'alert' : 'status'} className={`rounded-xl border px-3 py-2 text-[13px] ${kind === 'error' ? 'text-bad' : ''}`}>
      {children}
    </p>
  );
}

export function NotEnabled() {
  return (
    <AuthCard title="Accounts are off" subtitle="This server has no Supabase publishable key configured.">
      <Link href="/" className="text-[13px] underline">
        Back to the map
      </Link>
    </AuthCard>
  );
}
