import type { MetadataRoute } from 'next';

/** Web app manifest: makes AmpAtlas installable ("Add to Home Screen"), full-screen, with its own icon. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'AmpAtlas — EV charger locator',
    short_name: 'AmpAtlas',
    description: 'Find EV chargers across India. Crowd-verified status, weather and nearby amenities.',
    id: '/',
    start_url: '/?source=pwa',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#09090B',
    theme_color: '#09090B',
    categories: ['travel', 'navigation', 'utilities'],
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml' },
    ],
    shortcuts: [{ name: 'Saved stations', url: '/?tab=saved', icons: [{ src: '/icon-192.png', sizes: '192x192' }] }],
  };
}
