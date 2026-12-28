'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import { AuthCard, Field, FormMessage, NotEnabled, SubmitButton } from '@/components/auth/AuthCard';
import { authApi } from '@/lib/auth/browser';
import { authEnabled, MIN_PASSWORD, safeNext } from '@/lib/auth/config';

function LoginForm() {
  const router = useRouter();
  const sp = useSearchParams();
  const next = safeNext(sp.get('next'));
  const [mode, setMode] = useState<'signin' | 'signup'>(sp.get('mode') === 'signup' ? 'signup' : 'signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [resent, setResent] = useState(false);

  if (!authEnabled) return <NotEnabled />;

  const account = { email: email.trim(), password };

  function done() {
    router.replace(next);
    router.refresh();
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const r = await authApi(mode, mode === 'signup' ? { ...account, name: name.trim() } : account);
    setBusy(false);
    if (r.ok) return r.needsCode ? setConfirming(true) : done();
    if (r.code === 'UserNotConfirmedException') {
      // They signed up earlier but never entered the code: send a fresh one.
      setConfirming(true);
      return resend();
    }
    setError(r.error);
  }

  async function confirm(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const r = await authApi('confirm', { ...account, code });
    setBusy(false);
    if (r.ok) done();
    else setError(r.error);
  }

  async function resend() {
    setError(null);
    setResent(false);
    const r = await authApi('resend', { email: account.email });
    if (r.ok) setResent(true);
    else setError(r.error);
  }

  if (confirming) {
    return (
      <AuthCard title="Check your email" subtitle={<>We sent a confirmation code to <b className="text-fg">{account.email}</b>.</>}>
        <form onSubmit={confirm} className="space-y-4">
          <Field label="Code" required value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" inputMode="numeric" />
          {error && <FormMessage kind="error">{error}</FormMessage>}
          {resent && !error && <FormMessage kind="ok">Code sent. It can take a minute; check spam too.</FormMessage>}
          <SubmitButton busy={busy}>Confirm email</SubmitButton>
        </form>
        <div className="mt-4 flex justify-between text-[13px] text-muted">
          <button type="button" onClick={resend} className="underline">Send a new code</button>
          <button type="button" onClick={() => { setConfirming(false); setMode('signin'); setCode(''); setError(null); }} className="underline">
            Back to sign in
          </button>
        </div>
      </AuthCard>
    );
  }

  const signup = mode === 'signup';
  return (
    <AuthCard
      title={signup ? 'Create your account' : 'Sign in'}
      subtitle={signup ? 'Get credit for your reports and photos, and keep bookmarks on every device.' : 'Welcome back.'}
      footer={
        <>
          {signup ? 'Already have an account?' : 'New to AmpAtlas?'}{' '}
          <button type="button" className="text-fg underline" onClick={() => { setMode(signup ? 'signin' : 'signup'); setError(null); }}>
            {signup ? 'Sign in' : 'Create an account'}
          </button>
          <span className="mx-2">·</span>
          <Link href="/" className="underline">Continue without an account</Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        {signup && (
          <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="Shown on your contributions" maxLength={60} />
        )}
        <Field label="Email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        <Field
          label="Password"
          type="password"
          required
          minLength={signup ? MIN_PASSWORD : undefined}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={signup ? 'new-password' : 'current-password'}
          placeholder={signup ? `At least ${MIN_PASSWORD} characters` : undefined}
        />
        {error && <FormMessage kind="error">{error}</FormMessage>}
        <SubmitButton busy={busy}>{signup ? 'Create account' : 'Sign in'}</SubmitButton>
        {!signup && (
          <Link href="/forgot-password" className="block text-center text-[13px] text-muted underline">
            Forgot your password?
          </Link>
        )}
      </form>
    </AuthCard>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
