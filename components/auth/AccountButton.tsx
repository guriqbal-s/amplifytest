'use client';

import { LogIn } from 'lucide-react';
import Link from 'next/link';
import type { AuthUser } from '@/lib/auth/config';

/** Round button in the command bar: initial when signed in (→ account page), sign-in icon otherwise. */
export default function AccountButton({ user, ready }: { user: AuthUser | null; ready: boolean }) {
  if (!ready) return <span className="h-9 w-9 shrink-0" aria-hidden />;
  if (!user) {
    return (
      <Link href="/login" aria-label="Sign in" title="Sign in" className="btn-ghost !h-9 !w-9 !px-0">
        <LogIn size={16} />
      </Link>
    );
  }
  return (
    <Link
      href="/account"
      aria-label={`Account: ${user.name}`}
      title={user.email}
      className="mono flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-fg text-[13px] font-semibold uppercase text-bg"
    >
      {user.name.slice(0, 1) || '•'}
    </Link>
  );
}
