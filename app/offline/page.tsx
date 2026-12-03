import { AuthCard } from '@/components/auth/AuthCard';
import ReloadButton from './ReloadButton';

export const metadata = { title: 'Offline — AmpAtlas' };

/** Shown by the service worker when there's no connection and no cached copy of the page. */
export default function OfflinePage() {
  return (
    <AuthCard title="You're offline" subtitle="AmpAtlas needs a connection to load chargers and live status.">
      <p className="mb-4 text-[13px] text-muted">Check your mobile data or Wi-Fi, then try again.</p>
      <ReloadButton />
    </AuthCard>
  );
}
