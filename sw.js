const CACHE_NAME = 'flexdesk-shell-v24';
const SHELL = ['./','./index.html','./styles.css?v=24','./app.js?v=24','./auth.js?v=21','./firebase-config.js?v=17','./manifest.webmanifest','./icon.svg','./icon-180.png','./icon-192.png','./icon-512.png','./mascot.png','./store.html','./store.css?v=25','./store.js?v=25','./store-hero.webp'];
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(SHELL);
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('flexdesk-shell-') && key !== CACHE_NAME).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) (await caches.open(CACHE_NAME)).put('./index.html',response.clone());
        return response;
      } catch { return (await caches.match(request)) || (await caches.match('./index.html')) || Response.error(); }
    })());
    return;
  }
  // Firebase SDK modules must be fetched from Google's CDN, never cached by this worker.
  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok) (await caches.open(CACHE_NAME)).put(request,response.clone());
    return response;
  })());
});
