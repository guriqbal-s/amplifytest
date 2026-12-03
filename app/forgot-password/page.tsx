'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { AuthCard, Field, FormMessage, NotEnabled, SubmitButton } from '@/components/auth/AuthCard';
import { getBrowserSupabase } from '@/lib/auth/browser';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sb = getBrowserSupabase();
  if (!sb) return <NotEnabled />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!sb) return;
    setBusy(true);
    setError(null);
    const { error } = await sb.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/auth/callback?next=/account/password`,
    });
    setBusy(false);
    // Don't reveal whether the address has an account; only surface rate limits.
    if (error && /rate limit/i.test(error.message)) setError('Too many requests. Please wait a few minutes and try again.');
    else setSent(true);
  }

  return (
    <AuthCard
      title="Reset your password"
      subtitle="We'll email you a link to choose a new one."
      footer={<Link href="/login" className="underline">Back to sign in</Link>}
    >
      {sent ? (
        <FormMessage kind="ok">If an account exists for {email.trim()}, a reset link is on its way. Check spam too.</FormMessage>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Field label="Email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
          {error && <FormMessage kind="error">{error}</FormMessage>}
          <SubmitButton busy={busy}>Send reset link</SubmitButton>
        </form>
      )}
    </AuthCard>
  );
}
