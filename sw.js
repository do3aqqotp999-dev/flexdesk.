importScripts('https://www.gstatic.com/firebasejs/13.5.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/13.5.1/firebase-messaging-compat.js');
importScripts('./firebase-config.js');

firebase.initializeApp(self.FIREBASE_CONFIG);
const pushMessaging = firebase.messaging();
pushMessaging.onBackgroundMessage(payload => {
  const data = payload?.data || {};
  const title = data.title || 'طلب جديد — Flexi Net Store';
  const options = {
    body: data.body || 'وصلك طلب جديد. افتح لوحة التحكم لمراجعته.',
    icon: './icon-192.png',
    badge: './icon-180.png',
    tag: data.tag || `flexi-store-order-${data.orderCode || 'new'}`,
    renotify: true,
    requireInteraction: true,
    vibrate: [120, 60, 120],
    data: { url: data.url || './?open=storeOrders' }
  };
  return self.registration.showNotification(title, options);
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || './?open=storeOrders', self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if ('navigate' in client) {
        await client.navigate(target);
        return client.focus();
      }
    }
    return self.clients.openWindow(target);
  })());
});

const CACHE_NAME = 'flexdesk-shell-v38';
const SHELL = ['./','./index.html','./styles.css?v=27','./app.js?v=29','./auth.js?v=24','./firebase-config.js?v=18','./manifest.webmanifest','./icon.svg','./icon-180.png','./icon-192.png','./icon-512.png','./mascot.png','./store.html','./store.css?v=35','./store.js?v=37','./store-hero.webp'];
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
