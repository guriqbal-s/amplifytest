'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import { AuthCard, Field, FormMessage, NotEnabled, SubmitButton } from '@/components/auth/AuthCard';
import { getBrowserSupabase } from '@/lib/auth/browser';
import { MIN_PASSWORD, safeNext } from '@/lib/auth/config';

function friendly(msg: string): string {
  if (/invalid login credentials/i.test(msg)) return 'Wrong email or password.';
  if (/email not confirmed/i.test(msg)) return 'Please confirm your email first — check your inbox for the link.';
  if (/already registered|already exists/i.test(msg)) return 'An account with this email already exists. Try signing in.';
  if (/rate limit/i.test(msg)) return 'Too many attempts. Please wait a few minutes and try again.';
  return msg;
}

function LoginForm() {
  const router = useRouter();
  const sp = useSearchParams();
  const next = safeNext(sp.get('next'));
  const [mode, setMode] = useState<'signin' | 'signup'>(sp.get('mode') === 'signup' ? 'signup' : 'signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(sp.get('error'));
  const [sentTo, setSentTo] = useState<string | null>(null);

  const sb = getBrowserSupabase();
  if (!sb) return <NotEnabled />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!sb) return;
    setError(null);
    if (mode === 'signup' && password.length < MIN_PASSWORD) {
      setError(`Use at least ${MIN_PASSWORD} characters for your password.`);
      return;
    }
    setBusy(true);
    try {
      if (mode === 'signin') {
        const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
        if (error) return setError(friendly(error.message));
        router.replace(next);
        router.refresh();
      } else {
        const { data, error } = await sb.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { display_name: name.trim() },
            emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
          },
        });
        if (error) return setError(friendly(error.message));
        // Supabase returns a user with no identities when the email is already registered.
        if (data.user && data.user.identities?.length === 0) return setError(friendly('already registered'));
        if (data.session) {
          router.replace(next);
          router.refresh();
        } else {
          setSentTo(email.trim());
        }
      }
    } finally {
      setBusy(false);
    }
  }

  if (sentTo) {
    return (
      <AuthCard title="Check your email" subtitle={<>We sent a confirmation link to <b className="text-fg">{sentTo}</b>.</>}>
        <p className="text-[13px] text-muted">Open it on this device to finish creating your account. It can take a minute; check spam too.</p>
        <button type="button" onClick={() => { setSentTo(null); setMode('signin'); }} className="mt-4 text-[13px] underline">
          Back to sign in
        </button>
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
