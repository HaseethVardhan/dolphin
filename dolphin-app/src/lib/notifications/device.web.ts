import type { Section } from '@/components/shell/sections';
import { type Access, isDoneInTime, screenOf } from '@/lib/notifications/access';
import { addDevice, removeDevice, sendTest } from '@/lib/notifications/api';

/** It shows the notifications, also while no tab is open. It does nothing else, and keeps no pages. */
const WORKER = '/sw.js';

/** A browser that has never had notifications before introduces itself to its service first. */
const LONGEST_SUBSCRIBE_MS = 30_000;

/** A browser is asked in the settings and beside reminders, once it is clear what for. */
export const IS_ASKED_AT_WELCOME = false;

/** An iPad says that it is a Mac, but no Mac has a touch screen. */
function isApplePhone(): boolean {
  const { userAgent, maxTouchPoints } = navigator;
  return /iPhone|iPad|iPod/.test(userAgent) || (userAgent.includes('Macintosh') && maxTouchPoints > 1);
}

const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches;

/** The server has to have keys for browsers. */
export async function readAccess(webPushKey: string | null): Promise<Access> {
  if (!webPushKey || !window.isSecureContext) return 'unsupported';
  const canNotify = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (!canNotify) return isApplePhone() && !isInstalled() ? 'install' : 'unsupported';
  const { permission } = Notification;
  return permission === 'granted' ? 'allowed' : permission === 'denied' ? 'blocked' : 'ask';
}

/** Has the browser ask the user. Call it at once when they press something, or Safari does not ask. */
export async function askForAccess(): Promise<void> {
  await Notification.requestPermission();
}

/** No website can open the settings of the browser. */
export const openSystemSettings: (() => void) | null = null;

async function readSubscription(): Promise<PushSubscription | null> {
  if (!('serviceWorker' in navigator)) return null;
  const registration = await navigator.serviceWorker.getRegistration(WORKER);
  return (await registration?.pushManager?.getSubscription()) ?? null;
}

/** Tells the server where this browser gets its messages. The user has to allow them first. */
export async function register(userId: string, webPushKey: string | null): Promise<void> {
  if (!webPushKey) return;
  await navigator.serviceWorker.register(WORKER);
  const { pushManager } = await navigator.serviceWorker.ready;
  let subscription = await pushManager.getSubscription();
  // The server has new keys, and can send nothing to a browser that was given the old ones.
  if (subscription && keyOf(subscription) !== webPushKey) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await subscribe(pushManager, webPushKey);
  const { keys } = subscription.toJSON();
  await addDevice(userId, {
    platform: 'web',
    token: subscription.endpoint,
    webKeys: { p256dh: keys?.p256dh ?? '', auth: keys?.auth ?? '' },
  });
}

/** Some browsers have this turned off, and then never answer. */
async function subscribe(pushManager: PushManager, webPushKey: string): Promise<PushSubscription> {
  try {
    return await Promise.race([
      pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: webPushKey }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('No answer')), LONGEST_SUBSCRIBE_MS)),
    ]);
  } catch (error) {
    console.warn('[Notifications]', error);
    throw new Error('This browser cannot reach its notification service. Try again, or use another browser.');
  }
}

function keyOf({ options }: PushSubscription): string | null {
  if (!options.applicationServerKey) return null;
  return btoa(String.fromCharCode(...new Uint8Array(options.applicationServerKey)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

/**
 * Call it before the user signs out, or their reminders go on coming to this browser. It takes no more of them even
 * without a connection, and the server learns that with the next one.
 */
export async function unregister(userId?: string): Promise<void> {
  const subscription = await readSubscription().catch(() => null);
  if (!subscription) return;
  // Whoever uses the browser next should not read them.
  await clearShown().catch(console.warn);
  if (userId) await isDoneInTime(removeDevice(userId, subscription.endpoint));
  await subscription.unsubscribe().catch(console.warn);
}

export async function testThisDevice(userId: string): Promise<boolean> {
  const subscription = await readSubscription();
  return subscription !== null && sendTest(userId, subscription.endpoint);
}

/** The user is in the chat now, where all of it is. */
export async function clearShown(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration(WORKER);
  for (const shown of (await registration?.getNotifications()) ?? []) shown.close();
}

/** Calls `open` when the user clicks a notification and the app is open. Otherwise the browser opens the screen. */
export function onTap(open: (screen: Section['href']) => void): () => void {
  if (!('serviceWorker' in navigator)) return () => {};
  const { serviceWorker } = navigator;
  const handle = ({ data }: MessageEvent) => {
    if (data?.type === 'open') open(screenOf(data));
  };
  serviceWorker.addEventListener('message', handle);
  // Without it, messages wait for a page that was opened by a listener set in another way.
  serviceWorker.startMessages();
  return () => serviceWorker.removeEventListener('message', handle);
}
