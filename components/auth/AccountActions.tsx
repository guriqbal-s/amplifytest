'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { getBrowserSupabase } from '@/lib/auth/browser';
import { Field, FormMessage } from './AuthCard';

export default function AccountActions({ initialName, initialAlerts }: { initialName: string; initialAlerts: boolean }) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [alerts, setAlerts] = useState(initialAlerts);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  async function toggleAlerts() {
    const sb = getBrowserSupabase();
    if (!sb) return;
    const next = !alerts;
    setAlerts(next);
    const { error } = await sb.auth.updateUser({ data: { email_alerts: next } });
    if (error) {
      setAlerts(!next);
      setMsg({ kind: 'error', text: error.message });
    } else {
      await sb.auth.refreshSession();
      setMsg({ kind: 'ok', text: next ? 'Email alerts on.' : 'Email alerts off.' });
    }
  }

  async function saveName(e: FormEvent) {
    e.preventDefault();
    const sb = getBrowserSupabase();
    if (!sb) return;
    setBusy(true);
    const { error } = await sb.auth.updateUser({ data: { display_name: name.trim() } });
    if (!error) await sb.auth.refreshSession(); // new token carries the new name to the server
    setBusy(false);
    setMsg(error ? { kind: 'error', text: error.message } : { kind: 'ok', text: 'Name saved.' });
    if (!error) router.refresh();
  }

  async function signOut() {
    await getBrowserSupabase()?.auth.signOut();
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
