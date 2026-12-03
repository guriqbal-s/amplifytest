import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import PwaRegister from '@/components/PwaRegister';
import './globals.css';

// Self-hosted variable fonts via next/font: preloaded, hashed, with size-adjusted fallbacks (no layout shift).
// Same woff2 files as before (from @fontsource-variable), latin subset only.
const inter = localFont({
  src: '../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  variable: '--font-sans',
  weight: '100 900',
  display: 'swap',
  fallback: ['system-ui', 'Segoe UI', 'sans-serif'],
});
const mono = localFont({
  src: '../node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2',
  variable: '--font-mono',
  weight: '100 800',
  display: 'swap',
  fallback: ['ui-monospace', 'SF Mono', 'monospace'],
});

export const metadata: Metadata = {
  title: 'AmpAtlas — EV charger locator',
  description: 'Find EV chargers across India and beyond. Fast, free-tier-first, crowd-verified.',
  icons: {
    icon: [{ url: '/favicon.svg', type: 'image/svg+xml' }, { url: '/icon-192.png', sizes: '192x192', type: 'image/png' }],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180' }],
  },
  // iPhone "Add to Home Screen": full-screen, dark status bar, short name under the icon.
  appleWebApp: { capable: true, title: 'AmpAtlas', statusBarStyle: 'black-translucent' },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#09090B' },
    { media: '(prefers-color-scheme: light)', color: '#FAFAFA' },
  ],
};

// Applies the saved/system theme before first paint to avoid a flash.
const themeScript = `try{var t=localStorage.getItem('ampatlas:theme');if(!t)t=matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';document.documentElement.classList.add(t)}catch(e){document.documentElement.classList.add('dark')}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${inter.variable} ${mono.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="overflow-hidden bg-bg font-sans text-fg">
        {children}
        <PwaRegister />
      </body>
    </html>
  );
}
