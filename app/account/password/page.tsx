'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { AuthCard, Field, FormMessage, NotEnabled, SubmitButton } from '@/components/auth/AuthCard';
import { authApi, useUser } from '@/lib/auth/browser';
import { authEnabled, MIN_PASSWORD } from '@/lib/auth/config';

/** Change the password of the signed-in account. Forgotten passwords go through /forgot-password. */
export default function NewPasswordPage() {
  const router = useRouter();
  const { user, ready } = useUser();
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!authEnabled) return <NotEnabled />;
  if (ready && !user) {
    return (
      <AuthCard title="Signed out" subtitle="Sign in to change your password.">
        <Link href="/login?next=/account/password" className="text-[13px] underline">Sign in</Link>
      </AuthCard>
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (password !== confirm) return setError("The two passwords don't match.");
    setBusy(true);
    const r = await authApi('password', { current, password });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    router.replace('/account?updated=password');
    router.refresh();
  }

  return (
    <AuthCard
      title="Choose a new password"
      subtitle={user ? <>For {user.email}</> : undefined}
      footer={<Link href="/forgot-password" className="underline">Forgot your current password?</Link>}
    >
      <form onSubmit={submit} className="space-y-4">
        <Field label="Current password" type="password" required value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
        <Field label="New password" type="password" required minLength={MIN_PASSWORD} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        <Field label="Confirm password" type="password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
        {error && <FormMessage kind="error">{error}</FormMessage>}
        <SubmitButton busy={busy || !ready}>Save password</SubmitButton>
      </form>
    </AuthCard>
  );
}
