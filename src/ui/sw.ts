/** @file Service worker for offline caching and PWA support. */

// Replaced by `dist.sh` with a content hash and the generated asset list.
const CACHE_PREFIX = 'minesweeper-';
const CACHE_NAME = '__SW_CACHE_NAME__';
const PRECACHE_URLS_JSON = '__SW_PRECACHE_URLS__';
const PRECACHE_URLS: readonly string[] = PRECACHE_URLS_JSON.startsWith('[')
  ? (JSON.parse(PRECACHE_URLS_JSON) as string[])
  : [];

const sw = globalThis as unknown as ServiceWorkerGlobalScope;

sw.addEventListener('install', (event: ExtendableEvent) => {
  event.waitUntil(
    (async () => {
      if (PRECACHE_URLS.length > 0) {
        const cache = await caches.open(CACHE_NAME);
        // Bypass HTTP cache when populating the new cache so updated assets
        // from a fresh deploy are always stored atomically.
        await Promise.all(
          PRECACHE_URLS.map(url =>
            cache.add(new Request(url, {cache: 'reload'})),
          ),
        );
      }
      await sw.skipWaiting();
    })(),
  );
});

sw.addEventListener('activate', (event: ExtendableEvent) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map(key => caches.delete(key)),
      );
      await sw.clients.claim();
    })(),
  );
});

sw.addEventListener('fetch', (event: FetchEvent) => {
  const {request} = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== sw.location.origin) return;

  const swUrl = new URL('./sw.js', sw.location.href);
  if (url.pathname === swUrl.pathname) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      if (request.mode === 'navigate') {
        const target = url.pathname.endsWith('/help.html')
          ? './help.html'
          : './index.html';
        const cachedNav = await cache.match(target, {ignoreSearch: true});
        if (cachedNav) return cachedNav;
      }

      // Ignore query parameters (e.g. shared board_id/view URLs) when matching
      // precached app shell assets.
      const cached = await cache.match(request, {ignoreSearch: true});
      if (cached) return cached;

      return fetch(request);
    })(),
  );
});
