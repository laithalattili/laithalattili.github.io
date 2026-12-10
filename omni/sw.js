// LA Omni service worker.
// The app opens from the copy saved on this device and fetches a fresh copy in the background,
// used from the next open. With nothing saved yet (first open), the network is used.
// Bump CACHE_V on every deploy so old copies are dropped.
const CACHE_V = 'omni-v45';

self.addEventListener('install', e => { self.skipWaiting(); });

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_V).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  // ONLY same-origin GETs. Never touch Supabase/CDN calls or POSTs.
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? new Request(url.origin + url.pathname) : e.request;

  e.respondWith(
    caches.open(CACHE_V).then(cache =>
      cache.match(key, { ignoreSearch: true }).then(cached => {
        const fresh = fetch(e.request).then(res => {
          if (res && res.ok) cache.put(key, res.clone()).catch(() => {});
          return res;
        }).catch(() => cached);
        if (cached) { e.waitUntil(fresh); return cached; }
        return fresh;
      })
    )
  );
});
