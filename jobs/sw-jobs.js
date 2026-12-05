/* Spawn Jobs service worker. Scope is jobs/ only (registered with scope './'), so it cannot control the other apps
   hosted on this origin. Gateway calls are never cached. Only 'spawn-jobs-*' caches are ever touched.
   Also shows job alerts (web push) and opens the right job when one is tapped (model: spawn-finance/remind-sw.js). */
const CACHE = 'spawn-jobs-v0.3';
const FILES = [
  './', 'index.html', 'jobs-manifest.json', 'spawn-jobs-192.png', 'spawn-jobs-512.png',
  'css/sj.css', 'js/sj-core.js', 'js/sj-store.js', 'js/sj-api.js', 'js/sj-done.js', 'js/sj-gps.js'
];

// The push payload carries a RELATIVE url ('./?job=<id>') so it lands on jobs/, wherever the app is hosted.
function clickUrl(url, scope) {
  try { return new URL(url || './', scope).href; } catch (e) { return scope; }
}

function onPush(e) {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data && e.data.text && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Spawn Jobs', {
    body: d.body || 'You have a new job',
    tag: d.tag || 'spawn-jobs', renotify: true,
    icon: './spawn-jobs-192.png', badge: './spawn-jobs-192.png',
    data: { url: d.url || './' }
  }));
}

function onClick(e) {
  e.notification.close();
  const scope = self.registration.scope;
  const url = clickUrl((e.notification.data || {}).url, scope);
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) {
      if (String(c.url).indexOf(scope) === 0 && 'focus' in c) {
        c.postMessage({ type: 'sj-open', url }); // the open app keeps its state: it switches to that job itself
        return c.focus();
      }
    }
    return self.clients.openWindow(url);
  }));
}

if (typeof self !== 'undefined' && self.addEventListener) {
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

  self.addEventListener('push', onPush);
  self.addEventListener('notificationclick', onClick);
}

if (typeof module !== 'undefined') module.exports = { CACHE, FILES, clickUrl };
