/* Shows the notifications of Dolphin, also while no tab of it is open. It keeps no pages and answers no requests, so
   the app always comes from the network. */

const APP_SCREENS = ['/chat', '/tasks', '/memory', '/connections', '/settings'];

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  // Safari takes the permission back after a few messages that show nothing, so this shows something whatever comes.
  event.waitUntil(self.registration.showNotification(...toNotification(event.data)));
});

function toNotification(data) {
  let message = {};
  try {
    message = data?.json() ?? {};
  } catch {
    // Not from this version of the server.
  }
  const { title = 'Dolphin', body = 'Something is new in your chat.', url = '/chat', tag = 'dolphin' } = message;
  return [
    title,
    { body, tag, renotify: true, icon: '/icon-192.png', badge: '/badge-96.png', data: { url } },
  ];
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(open(event.notification.data?.url ?? '/chat'));
});

/** In a tab where the app is open already, so that nothing in it is lost. The landing page is not the app. */
async function open(url) {
  const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const apps = tabs.filter((tab) => APP_SCREENS.includes(new URL(tab.url).pathname.replace(/\/$/, '')));
  const app = apps.find((tab) => tab.focused) ?? apps.find((tab) => tab.visibilityState === 'visible') ?? apps[0];
  if (!app) return self.clients.openWindow(url);
  // Not every browser lets it come to the front, and then it still is on the right screen.
  await app.focus().catch(() => {});
  app.postMessage({ type: 'open', url });
}
