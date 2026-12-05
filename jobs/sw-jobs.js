/* Spawn Jobs service worker. Scope is jobs/ only (registered with scope './'), so it cannot control the other apps
   hosted on this origin. Gateway calls are never cached. Only 'spawn-jobs-*' caches are ever touched. */
const CACHE = 'spawn-jobs-v0.2';
const FILES = [
  './', 'index.html', 'jobs-manifest.json', 'spawn-jobs-192.png', 'spawn-jobs-512.png',
  'css/sj.css', 'js/sj-core.js', 'js/sj-store.js', 'js/sj-api.js', 'js/sj-done.js'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('spawn-jobs-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (url.pathname.indexOf('/functions/v1/') !== -1) return; // network only, never cached
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(req).then((res) => {
      if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('index.html') : Response.error())))
  );
});
