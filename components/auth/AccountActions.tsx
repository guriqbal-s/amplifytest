'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { authApi } from '@/lib/auth/browser';
import { Field, FormMessage } from './AuthCard';

export default function AccountActions({ initialName, initialAlerts }: { initialName: string; initialAlerts: boolean }) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [alerts, setAlerts] = useState(initialAlerts);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  async function toggleAlerts() {
    const next = !alerts;
    setAlerts(next);
    const r = await authApi('profile', { alerts: next });
    if (!r.ok) setAlerts(!next);
    setMsg(r.ok ? { kind: 'ok', text: next ? 'Email alerts on.' : 'Email alerts off.' } : { kind: 'error', text: r.error });
  }

  async function saveName(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await authApi('profile', { name: name.trim() });
    setBusy(false);
    setMsg(r.ok ? { kind: 'ok', text: 'Name saved.' } : { kind: 'error', text: r.error });
    if (r.ok) router.refresh();
  }

  async function signOut() {
    const r = await authApi('signout');
    if (!r.ok) return setMsg({ kind: 'error', text: r.error });
    router.replace('/');
    router.refresh();
  }

  return (
    <div className="mt-6 space-y-5">
      <form onSubmit={saveName} className="flex items-end gap-2">
        <div className="flex-1">
          <Field label="Display name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="name" />
        </div>
        <button type="submit" disabled={busy || name.trim() === initialName} className="btn-ghost h-11 border px-4 disabled:opacity-50">
          Save
        </button>
      </form>
      <label className="flex cursor-pointer items-start gap-3 rounded-2xl border px-3 py-3">
        <input type="checkbox" checked={alerts} onChange={toggleAlerts} className="mt-0.5 h-4 w-4 accent-[rgb(var(--accent-rgb))]" />
        <span className="text-[13px]">
          Email me when a station I saved is reported offline
          <span className="block text-[11px] text-muted">At most one email per station per day.</span>
        </span>
      </label>
      {msg && <FormMessage kind={msg.kind}>{msg.text}</FormMessage>}
      <div className="flex gap-2">
        <Link href="/account/password" className="btn-ghost h-11 flex-1 justify-center border">
          Change password
        </Link>
        <button type="button" onClick={signOut} className="btn-ghost h-11 flex-1 justify-center border">
          Sign out
        </button>
      </div>
    </div>
  );
}
