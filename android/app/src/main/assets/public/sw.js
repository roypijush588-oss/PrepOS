const CACHE_PREFIX = 'madhyamik-focus-';
const CACHE_VERSION = 'v2-45a0771683';
const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`;

const PRECACHE_URLS = [
  "/",
  "/apple-touch-icon.png",
  "/assets/index-Bfn3jJ_1.js",
  "/assets/index-ChhexS3E.css",
  "/icon-192.png",
  "/icon-512.png",
  "/icon.svg",
  "/index.html",
  "/manifest.json",
  "/sounds/alarm_classic_chime.wav",
  "/sounds/alarm_crystal_bell.wav",
  "/sounds/alarm_digital_beep.wav",
  "/sounds/alarm_galaxy_harp.wav",
  "/sounds/alarm_radar_pulse.wav",
  "/sounds/alarm_sunrise_marimba.wav"
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await Promise.all(
        PRECACHE_URLS.map(async (url) => {
          try {
            const response = await fetch(new Request(url, { cache: 'reload' }));
            if (response && response.ok) {
              await cache.put(url, response);
            }
          } catch {
            // Keep install resilient if an optional path is unavailable
          }
        })
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((oldKey) => caches.delete(oldKey))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept Vite dev internals, Capacitor bridge scripts, or workspace attachment assets
  if (
    url.pathname.startsWith('/@') ||
    url.pathname.startsWith('/node_modules/') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/assets/aistudio/') ||
    url.pathname === '/capacitor.js' ||
    url.pathname.startsWith('/cordova') ||
    url.pathname === '/sw.js'
  ) {
    return;
  }

  const isNavigation =
    request.mode === 'navigate' ||
    request.destination === 'document' ||
    (request.headers.get('accept') || '').includes('text/html');

  if (isNavigation) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        try {
          const networkResponse = await fetch(request);
          if (networkResponse && networkResponse.ok) {
            cache.put(request, networkResponse.clone()).catch(() => {});
            if (url.pathname === '/' || url.pathname === '/index.html') {
              cache.put('/index.html', networkResponse.clone()).catch(() => {});
            }
          }
          return networkResponse;
        } catch {
          return (
            (await cache.match(request, { ignoreSearch: true, ignoreVary: true })) ||
            (await cache.match('/index.html', { ignoreVary: true })) ||
            (await cache.match('/', { ignoreVary: true })) ||
            Response.error()
          );
        }
      })()
    );
    return;
  }

  // Cache-first for static & Vite-hashed production assets
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached =
        (await cache.match(request, { ignoreVary: true })) ||
        (await cache.match(url.pathname, { ignoreSearch: true, ignoreVary: true }));
      if (cached) {
        return cached;
      }

      try {
        const networkResponse = await fetch(request);
        if (
          networkResponse &&
          networkResponse.status === 200 &&
          (networkResponse.type === 'basic' || networkResponse.type === 'cors')
        ) {
          cache.put(request, networkResponse.clone()).catch(() => {});
        }
        return networkResponse;
      } catch {
        return Response.error();
      }
    })()
  );
});
