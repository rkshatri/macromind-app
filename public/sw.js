/* MacroMind service worker: web push only (no caching yet). */
/* Push payloads are empty by design; the message is fetched with the session cookie. */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

const FALLBACK = { title: 'MacroMind', body: 'Your MacroMind day is ready', url: '/today', tag: 'macromind' };

self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let msg = FALLBACK;
      try {
        const res = await fetch('/api/push/message', { credentials: 'include', cache: 'no-store' });
        if (res.ok) {
          const m = await res.json();
          if (m && m.title) msg = { ...FALLBACK, ...m };
        }
      } catch (e) {
        /* offline or server error: show the generic message */
      }
      await self.registration.showNotification(msg.title, {
        body: msg.body,
        tag: msg.tag,
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        data: { url: msg.url || '/today' },
      });
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/today', self.location.origin);
  target.searchParams.set('src', 'push'); // lets the app count reminder opens
  const url = target.href;
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const w of wins) {
        if (new URL(w.url).origin === self.location.origin) {
          await w.focus();
          if ('navigate' in w && w.url !== url) {
            try {
              await w.navigate(url);
            } catch (e) {
              /* cross-scope or uncontrolled client: focusing is enough */
            }
          }
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
