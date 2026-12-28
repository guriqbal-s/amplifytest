'use client';

import { useEffect, useState } from 'react';
import { authEnabled, SIGNED_IN_HINT, type AuthUser } from './config';

export type AuthAction = 'signin' | 'signup' | 'confirm' | 'resend' | 'forgot' | 'reset' | 'password' | 'profile' | 'signout';
export type AuthResult = { ok: true; needsCode?: boolean } | { ok: false; error: string; code?: string };

/** Calls /api/auth/<action>. Never throws. */
export async function authApi(action: AuthAction, body: Record<string, unknown> = {}): Promise<AuthResult> {
  try {
    const res = await fetch(`/api/auth/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return res.ok ? { ...data, ok: true } : { ok: false, error: data.error ?? 'Something went wrong. Please try again.', code: data.code };
  } catch {
    return { ok: false, error: 'No connection. Please try again.' };
  }
}

/** Current signed-in user. Signed-out visitors cost no request. */
export function useUser() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [ready, setReady] = useState(!authEnabled);
  useEffect(() => {
    if (!authEnabled) return;
    if (!document.cookie.includes(`${SIGNED_IN_HINT}=1`)) {
      setReady(true);
      return;
    }
    let alive = true;
    fetch('/api/auth/me')
      .then((r) => (r.ok ? r.json() : { user: null }))
      .catch(() => ({ user: null }))
      .then((d: { user: AuthUser | null }) => {
        if (!alive) return;
        setUser(d.user);
        setReady(true);
      });
    return () => {
      alive = false;
    };
  }, []);
  return { user, ready, enabled: authEnabled };
}
