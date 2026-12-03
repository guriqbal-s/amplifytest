'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { AuthCard, Field, FormMessage, NotEnabled, SubmitButton } from '@/components/auth/AuthCard';
import { useUser } from '@/lib/auth/browser';
import { getBrowserSupabase } from '@/lib/auth/client';
import { MIN_PASSWORD } from '@/lib/auth/config';

/** Set a new password: reached from the reset-password email, or from the account page. */
export default function NewPasswordPage() {
  const router = useRouter();
  const { user, ready } = useUser();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sb = getBrowserSupabase();
  if (!sb) return <NotEnabled />;
  if (ready && !user) {
    return (
      <AuthCard title="Link expired" subtitle="Your reset link is no longer valid.">
        <Link href="/forgot-password" className="text-[13px] underline">Request a new link</Link>
      </AuthCard>
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!sb) return;
    setError(null);
    if (password.length < MIN_PASSWORD) return setError(`Use at least ${MIN_PASSWORD} characters.`);
    if (password !== confirm) return setError("The two passwords don't match.");
    setBusy(true);
    const { error } = await sb.auth.updateUser({ password });
    setBusy(false);
    if (error) return setError(/different from the old/i.test(error.message) ? 'Choose a password you haven’t used before.' : error.message);
    router.replace('/account?updated=password');
    router.refresh();
  }

  return (
    <AuthCard title="Choose a new password" subtitle={user ? <>For {user.email}</> : undefined}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="New password" type="password" required minLength={MIN_PASSWORD} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        <Field label="Confirm password" type="password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
        {error && <FormMessage kind="error">{error}</FormMessage>}
        <SubmitButton busy={busy || !ready}>Save password</SubmitButton>
      </form>
    </AuthCard>
  );
}
