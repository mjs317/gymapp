/* Minimal service worker: cache app shell for offline load. Writes are queued in app.js until online. */
const CACHE = 'gym-v1';
const SHELL = ['index.html', 'styles.css', 'app.js', 'manifest.json', 'icons/icon-192.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll(SHELL);
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  if (e.request.url.startsWith(self.location.origin) && !e.request.url.includes('script.google') && e.request.method === 'GET') {
    e.respondWith(
      caches.match(e.request).then(function (cached) {
        return cached || fetch(e.request).then(function (res) {
          var clone = res.clone();
          if (res.ok && res.type === 'basic') caches.open(CACHE).then(function (cache) { cache.put(e.request, clone); });
          return res;
        });
      })
    );
  }
});
