import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AuthCard, NotEnabled } from '@/components/auth/AuthCard';
import AccountActions from '@/components/auth/AccountActions';
import { authEnabled } from '@/lib/auth/config';
import { getCurrentUser } from '@/lib/auth/server';
import { dbUserContact, dbUserStats } from '@/lib/store';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Your account — AmpAtlas' };

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ updated?: string }> }) {
  if (!authEnabled) return <NotEnabled />;
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/account');
  const [stats, contact] = await Promise.all([dbUserStats(user.id).catch(() => null), dbUserContact(user.id).catch(() => null)]);
  const { updated } = await searchParams;
  const name = contact?.name || user.name;

  const stat = (n: number | undefined, label: string) => (
    <div className="rounded-2xl border px-3 py-3 text-center">
      <div className="mono text-[20px] font-semibold">{n ?? '—'}</div>
      <div className="label mt-0.5">{label}</div>
    </div>
  );

  return (
    <AuthCard title={name} subtitle={user.email} footer={<Link href="/" className="underline">Back to the map</Link>}>
      {updated === 'password' && <p role="status" className="mb-4 rounded-xl border px-3 py-2 text-[13px]">Password updated.</p>}
      <div className="label mb-2">Your contributions</div>
      <div className="grid grid-cols-3 gap-2">
        {stat(stats?.reports, 'Reports')}
        {stat(stats?.photos, 'Photos')}
        {stat(stats?.bookmarks, 'Saved')}
      </div>
      <AccountActions initialName={name} initialAlerts={contact?.alerts ?? true} />
    </AuthCard>
  );
}
