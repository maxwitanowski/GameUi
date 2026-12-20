// Keeps the menu itself available offline. Network first, so a new deploy or sync shows up straight away.
const CACHE = 'console-menu-v3';
const EMULATOR = 'console-emulator-4.2.3';
const SHELL = [
  './',
  'index.html',
  'play.html',
  'js/retro.js',
  'js/romdb.js',
  'js/play.js',
  'styles.css',
  'manifest.webmanifest',
  'js/main.js',
  'js/store.js',
  'js/input.js',
  'js/focus.js',
  'js/launch.js',
  'data/xbox.json',
  'data/psn.json',
  'icons/icon-180.png',
  'icons/icon-192.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== EMULATOR).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // The emulator for the Retro section is versioned and never changes: keep it once fetched, so it works offline.
  if (url.hostname === 'cdn.emulatorjs.org') {
    e.respondWith(
      caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
        if (res.ok || res.type === 'opaque') {
          const copy = res.clone();
          caches.open(EMULATOR).then((c) => c.put(e.request, copy));
        }
        return res;
      }))
    );
    return;
  }
  if (url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || Response.error()))
  );
});
