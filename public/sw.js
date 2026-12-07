// Network-first for app files so updates show up right away; cache as offline fallback.
const CACHE = 'bt-v1';
self.addEventListener('install', (e) => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/__/')) return;
  e.respondWith(fetch(e.request).then((r) => {
    const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r;
  }).catch(() => caches.match(e.request)));
});
// Tapping the nap alert opens the app.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((cs) => (cs[0] ? cs[0].focus() : self.clients.openWindow('./'))));
});

// Push from the server checker (data-only Firebase Cloud Messaging message). Always show something: browsers require it.
self.addEventListener('push', (e) => {
  let d = {};
  try { const p = e.data.json(); d = p.data || p.notification || p; } catch { /* no payload */ }
  e.waitUntil(self.registration.showNotification(d.title || 'Baby tracker', {
    body: d.body || '', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: d.tag || 'baby', renotify: true,
  }));
});
