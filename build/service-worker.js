// Build template: Vite replaces these markers with the final assets and content hashes.
const CACHE_NAME = __PRECACHE_VERSION__;
const PRECACHE_ENTRIES = __PRECACHE_ENTRIES__;
const ASSETS = new Map(PRECACHE_ENTRIES.map(entry => [entry.url, entry]));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(CACHE_NAME);
      // addAll is atomic. Integrity rejects HTML fallback pages and mismatched deployments,
      // even when the server returns 200 for a missing JavaScript/CSS/JSON file.
      await cache.addAll(PRECACHE_ENTRIES.map(entry => new Request(entry.url, {
        cache: 'reload', integrity: entry.integrity,
      })));
    } catch (error) {
      await caches.delete(CACHE_NAME);
      throw error;
    }
  })());
  // Let existing tabs finish with their current build. An update activates once they close.
  // skipWaiting here could pair old pages with new assets and destroy their offline cache.
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name !== CACHE_NAME &&
      (name.startsWith('hifzflow-precache-') || /^hifzflow-v\d/.test(name)))
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

async function cachedAsset(path) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(path);
  if (cached) return cached;
  // Recover an evicted entry online only if it still belongs to this exact build.
  try {
    const entry = ASSETS.get(path);
    const response = await fetch(new Request(path, { cache: 'no-cache', integrity: entry.integrity }));
    if (response.ok) await cache.put(path, response.clone());
    return response;
  } catch {
    return new Response('Offline file unavailable. Reconnect to restore the app.', {
      status: 503, headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' },
    });
  }
}

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return; // Audio/fonts are not required app-shell files.
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(fetch(event.request).catch(() => new Response(
      JSON.stringify({ success: false, offline: true }), {
        status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      })));
    return;
  }
  if (event.request.method !== 'GET') return;
  const path = url.pathname === '/' ? '/index.html' : url.pathname;
  // Version and reload query strings do not change these build-pinned static files.
  if (ASSETS.has(path)) event.respondWith(cachedAsset(path));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const app = windows.find(client => new URL(client.url).origin === self.location.origin);
    if (app) return app.focus();
    return self.clients.openWindow('/');
  })());
});
