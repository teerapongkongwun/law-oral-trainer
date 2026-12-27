const CACHE_NAME = 'law-oral-trainer-v17';
const CORE_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './data/midterm-bank.js',
  './data/finals-222.js',
  './data/finals-223.js',
  './data/finals-405.js',
  './data/finals-408.js',
  './data/finals-468.js',
  './data/finals-473.js',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Never cache external API calls (e.g. Gemini API)
  if (url.origin !== self.location.origin) return;

  // Network-first for HTML/JS/CSS/manifest so updates arrive quickly, with cache fallback offline
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
  );
});
