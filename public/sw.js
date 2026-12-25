// KILL SWITCH — never delete this file. TennisArc once shipped an offline-first service worker; any
// browser that still has it registered re-checks /sw.js on its next visit, gets this instead, and is
// unregistered with its caches cleared. If the file were missing, the SPA rewrite in vercel.json would
// answer with HTML, the update would fail, and that browser would show the old cached app forever.
// Nothing registers a service worker any more. Guarded by tests/static-files.test.ts.
self.addEventListener('install', (e) => {
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  self.registration.unregister()
    .then(() => self.clients.matchAll())
    .then((clients) => {
      clients.forEach((client) => {
        if (client instanceof WindowClient)
          client.navigate(client.url);
      });
      return Promise.resolve();
    })
    .then(() => {
      self.caches.keys().then((cacheNames) => {
        Promise.all(
          cacheNames.map((cacheName) => {
            return self.caches.delete(cacheName);
          }),
        );
      })
    });
});
