'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { AuthCard, Field, FormMessage, NotEnabled, SubmitButton } from '@/components/auth/AuthCard';
import { authApi } from '@/lib/auth/browser';
import { authEnabled, MIN_PASSWORD } from '@/lib/auth/config';

/** Step 1: email a reset code. Step 2: enter it with a new password, which also signs you in. */
export default function ForgotPasswordPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!authEnabled) return <NotEnabled />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = sent ? await authApi('reset', { email: email.trim(), code, password }) : await authApi('forgot', { email: email.trim() });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    if (!sent) return setSent(true);
    router.replace('/account?updated=password');
    router.refresh();
  }

  return (
    <AuthCard
      title={sent ? 'Choose a new password' : 'Reset your password'}
      subtitle={sent ? undefined : "We'll email you a code to choose a new one."}
      footer={
        <>
          {sent && (
            <>
              <button type="button" className="underline" onClick={() => { setSent(false); setCode(''); setError(null); }}>Send a new code</button>
              <span className="mx-2">·</span>
            </>
          )}
          <Link href="/login" className="underline">Back to sign in</Link>
        </>
      }
    >
      {/* Keyed so the two steps never share input elements. */}
      <form key={sent ? 'reset' : 'request'} onSubmit={submit} className="space-y-4">
        {sent ? (
          <>
            <FormMessage kind="ok">If an account exists for {email.trim()}, a code is on its way. Check spam too.</FormMessage>
            <Field label="Code" required value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" inputMode="numeric" />
            <Field label="New password" type="password" required minLength={MIN_PASSWORD} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" placeholder={`At least ${MIN_PASSWORD} characters`} />
          </>
        ) : (
          <Field label="Email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        )}
        {error && <FormMessage kind="error">{error}</FormMessage>}
        <SubmitButton busy={busy}>{sent ? 'Save password' : 'Send code'}</SubmitButton>
      </form>
    </AuthCard>
  );
}
