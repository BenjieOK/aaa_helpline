/*
 * AnyAdvice Helpline service worker: shows check-in reminder notifications
 * sent by the server (Web Push) and opens the Mood check-in when tapped.
 * "Later" closes the notification and tells an open app to hide its in-app
 * reminder until the next one. It does not cache pages or store any data.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data && event.data.text() }; }
  event.waitUntil(self.registration.showNotification(data.title || 'Time for your check-in', {
    body: data.body || 'How are you feeling right now? It takes 10 seconds.',
    icon: '/icon-192.png',
    badge: '/badge-96.png',
    tag: 'mood-checkin',
    renotify: true,
    timestamp: Date.now(),
    actions: [
      { action: 'checkin', title: 'Check in' },
      { action: 'later', title: 'Later' },
    ],
    data: { url: data.url || '/mood?checkin' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const windows = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (event.action === 'later') {
    event.waitUntil(windows().then((list) => list.forEach((client) => client.postMessage({ type: 'checkin-later' }))));
    return;
  }
  const url = new URL(event.notification.data?.url || '/mood?checkin', self.location.origin).href;
  event.waitUntil((async () => {
    const open = (await windows()).find((client) => client.url.startsWith(self.location.origin));
    if (open) {
      await open.focus();
      await open.navigate(url).catch(() => undefined);
      return;
    }
    await self.clients.openWindow(url);
  })());
});
