/*
 * AnyAdvice Helpline service worker: shows check-in reminder notifications
 * sent by the server (Web Push) and opens the Mood check-in when tapped.
 * It does not cache pages or store any data.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data && event.data.text() }; }
  event.waitUntil(self.registration.showNotification(data.title || 'Mood check-in', {
    body: data.body || 'How are you feeling right now?',
    icon: '/icon-192.png',
    badge: '/badge-96.png',
    tag: 'mood-checkin',
    renotify: true,
    data: { url: data.url || '/mood' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/mood', self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = windows.find((client) => client.url.startsWith(self.location.origin));
    if (open) {
      await open.focus();
      if (!open.url.endsWith('/mood')) await open.navigate(url).catch(() => undefined);
      return;
    }
    await self.clients.openWindow(url);
  })());
});
