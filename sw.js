/*
 * Thrash Archive Tools — service worker
 * Caches application assets for offline use. User archives are never
 * cached here: they only exist as in-memory object URLs during a session.
 */

const CACHE = 'thrash-archive-v10';

const ASSETS = [
  './',
  'index.html',
  'css/style.css',
  'css/shell.css',
  'manifest.json',
  'assets/icons/icon.svg',
  'js/app.js',
  'js/shell.js',
  'js/core.js',
  'js/file-handler.js',
  'js/archive-ops.js',
  'js/worker.js',
  'vendor/jszip.min.js',
  'vendor/fflate.esm.js',
  'vendor/unrarit.module.js',
  'vendor/7z/7zz.es6.js',
  'vendor/7z/7zz.wasm',
  'js/features/zip-extract.js',
  'js/features/zip-create.js',
  'js/features/tar-extract.js',
  'js/features/gzip-compress.js',
  'js/features/viewer.js',
  'js/features/inspector.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('thrash-archive-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;

  // Navigations go to the network first so a new deploy (and its new asset
  // hashes) is picked up on the next visit instead of being pinned by the
  // previous cache until CACHE changes.
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put('index.html', copy));
          }
          return response;
        })
        .catch(() => caches.match('index.html'))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      return cached || fetch(event.request).then((response) => {
        if (response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        }
        return response;
      });
    }).catch(() => caches.match('index.html'))
  );
});
