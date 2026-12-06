// Network-only Service Worker:
// PWA kurulum desteğini korur, ancak hiçbir dosyayı çevrimdışı önbelleğe almaz.
// Sunucu veya ağ kapalıyken sayfa önbellekten açılmaz.

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const requestUrl = new URL(event.request.url);
  if (requestUrl.origin !== self.location.origin) return;

  event.respondWith(fetch(event.request, { cache: 'no-store' }));
});
