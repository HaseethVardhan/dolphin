import Constants from 'expo-constants';
import * as Device from 'expo-device';
import {
  addNotificationResponseReceivedListener,
  AndroidImportance,
  clearLastNotificationResponse,
  dismissAllNotificationsAsync,
  getExpoPushTokenAsync,
  getLastNotificationResponse,
  getPermissionsAsync,
  type NotificationResponse,
  requestPermissionsAsync,
  setAutoServerRegistrationEnabledAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
  unregisterForNotificationsAsync,
} from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { Linking, Platform } from 'react-native';

import type { Section } from '@/components/shell/sections';
import { type Access, isDoneInTime, screenOf } from '@/lib/notifications/access';
import { addDevice, removeDevice, sendTest } from '@/lib/notifications/api';

/** What the server knows this phone by. It is kept, because the next sign-out can be after the app was closed. */
const REGISTERED_KEY = 'dolphin-push-token';

/** The ids are those of `NOTIFICATIONS` on the server. Android never changes how loud one is once it is there. */
const CHANNELS = [
  { id: 'reminders', name: 'Reminders and tasks', importance: AndroidImportance.HIGH },
  { id: 'approvals', name: 'Approvals', importance: AndroidImportance.HIGH },
  { id: 'answers', name: 'Answers', importance: AndroidImportance.DEFAULT },
  { id: 'mail', name: 'New mail', importance: AndroidImportance.DEFAULT },
];

// With the app open too: a reminder has its time, and the server leaves out what is on the screen anyway.
setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

/** Set up with the push credentials, see NOTIFICATIONS_SETUP.md. Without it no message could ever arrive. */
const projectId: string | undefined =
  Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;

/** Only a real phone gets messages while the app is closed. */
const CAN_NOTIFY = Device.isDevice && Boolean(projectId);
export const IS_ASKED_AT_WELCOME = CAN_NOTIFY;

/** `webPushKey` is only for browsers. */
export async function readAccess(_webPushKey: string | null): Promise<Access> {
  if (!CAN_NOTIFY) return 'unsupported';
  const { granted, canAskAgain } = await getPermissionsAsync();
  return granted ? 'allowed' : canAskAgain ? 'ask' : 'blocked';
}

/** Has the system ask the user. It does so only once or twice, so say why first. */
export async function askForAccess(): Promise<void> {
  // Android 13 does not ask before there is a channel.
  await openChannels();
  await requestPermissionsAsync();
}

export const openSystemSettings: (() => void) | null = () => void Linking.openSettings();

async function openChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Promise.all(
    CHANNELS.map(({ id, ...channel }) => setNotificationChannelAsync(id, channel)),
  );
}

/** Tells the server where this phone gets its messages. The user has to allow them first. */
export async function register(userId: string, _webPushKey: string | null): Promise<void> {
  await openChannels();
  const token = (await getExpoPushTokenAsync({ projectId })).data;
  // First, so that signing out in the meantime takes it back too.
  await SecureStore.setItemAsync(REGISTERED_KEY, JSON.stringify({ userId, token }));
  try {
    await addDevice(userId, { platform: Platform.OS === 'ios' ? 'ios' : 'android', token });
  } catch (error) {
    const current = await readRegistered();
    if (current?.userId === userId && current.token === token) {
      await SecureStore.deleteItemAsync(REGISTERED_KEY).catch(console.warn);
    }
    throw error;
  }
  // The user signed out, or turned them off, while the server was on its way to know it.
  if (!(await readRegistered())) await takeBack({ userId, token });
}

interface Registered {
  userId: string;
  token: string;
}

async function readRegistered(): Promise<Registered | null> {
  const saved = await SecureStore.getItemAsync(REGISTERED_KEY).catch(() => null);
  if (!saved) return null;
  try {
    return JSON.parse(saved);
  } catch {
    return null;
  }
}

/** Without a connection or a session the phone itself no longer takes them, and the server learns that later. */
async function takeBack({ userId, token }: Registered): Promise<void> {
  if (await isDoneInTime(removeDevice(userId, token))) return;
  // Otherwise the next start of the app would register the phone again by itself.
  await setAutoServerRegistrationEnabledAsync(false).catch(console.warn);
  await unregisterForNotificationsAsync().catch(console.warn);
}

/** Call it before the user signs out, or their reminders go on coming to this device. */
export async function unregister(_userId?: string): Promise<void> {
  const registered = await readRegistered();
  if (!registered) return;
  // First, so that `register` sees it when both go on at the same time.
  await SecureStore.deleteItemAsync(REGISTERED_KEY).catch(console.warn);
  // Whoever has the phone next should not read them on its lock screen.
  await clearShown().catch(console.warn);
  await takeBack(registered);
}

export async function testThisDevice(userId: string): Promise<boolean> {
  const registered = await readRegistered();
  return registered !== null && sendTest(userId, registered.token);
}

/** The user is in the chat now, where all of it is. */
export async function clearShown(): Promise<void> {
  if (CAN_NOTIFY) await dismissAllNotificationsAsync();
}

/** Calls `open` when the user taps a notification, also for the tap that started the app. */
export function onTap(open: (screen: Section['href']) => void): () => void {
  if (!CAN_NOTIFY) return () => {};
  const handle = ({ notification }: NotificationResponse) => {
    // Or the app would go there again the next time it starts.
    clearLastNotificationResponse();
    open(screenOf(notification.request.content.data));
  };
  const first = getLastNotificationResponse();
  if (first) handle(first);
  const listener = addNotificationResponseReceivedListener(handle);
  return () => listener.remove();
}
