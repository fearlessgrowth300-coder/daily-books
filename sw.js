// Daybook service worker: keeps the app's own files so it opens offline.
// It only handles files from this website. Supabase and other outside
// addresses are never cached, so your books always come fresh from Supabase.
const CACHE = 'daybook-v18';
const SHELL = [
  './',
  'config.js',
  'supabase.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
  'icons/favicon-32.png',
  'jspdf.umd.min.js'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('daybook-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Supabase, fonts and anything else outside: straight to the network

  // Network first, so updates show up as soon as the phone is online.
  // When offline, fall back to the saved copy (and to the app page for any page visit).
  // A page visit waits at most 4 seconds for the network on a weak signal,
  // then opens the saved copy so the app still starts.
  const net = req.mode === 'navigate'
    ? Promise.race([fetch(req), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 4000))])
    : fetch(req);
  e.respondWith(
    net
      .then((res) => {
        if (res && res.ok && res.type === 'basic' && !res.redirected) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(req, { ignoreSearch: req.mode === 'navigate' }).then(
          (hit) => hit || (req.mode === 'navigate' ? caches.match('./') : Response.error())
        )
      )
  );
});
