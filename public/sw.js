/* AmpAtlas service worker: instant repeat loads + an offline screen. Never caches API data. */
const VERSION = 'v1';
const STATIC = `aa-static-${VERSION}`; // hashed Next.js assets (immutable)
const PAGES = `aa-pages-${VERSION}`; // last good copy of pages, for offline
const OFFLINE = '/offline';
const PRECACHE = [OFFLINE, '/icon-192.png', '/favicon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(PAGES).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('aa-') && ![STATIC, PAGES].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // map tiles, Cloudinary, Supabase: browser handles
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) return; // always live

  // Hashed build assets: cache-first (file names change on every deploy).
  if (url.pathname.startsWith('/_next/static/')) {
    e.respondWith(
      caches.open(STATIC).then(async (c) => {
        const hit = await c.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) c.put(req, res.clone());
        return res;
      }),
    );
    return;
  }

  // Pages: network-first; fall back to the last good copy, then the offline screen.
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && !url.pathname.startsWith('/account')) {
            const copy = res.clone();
            caches.open(PAGES).then((c) => c.put(url.pathname === '/' ? '/' : req, copy));
          }
          return res;
        })
        .catch(async () => (await caches.match(url.pathname === '/' ? '/' : req)) ?? (await caches.match(OFFLINE))),
    );
  }
});
