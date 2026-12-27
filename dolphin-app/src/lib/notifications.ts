import Constants from 'expo-constants';
import * as Device from 'expo-device';
import {
  AndroidImportance,
  getExpoPushTokenAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
} from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { registerPushToken, unregisterPushToken } from '@/lib/memory/api';

/** Longer than this nobody waits to sign out. */
const LONGEST_SIGN_OUT_MS = 3_000;
/** What the server knows this phone by. It is kept, because the next sign-out can be after the app was closed. */
const REGISTERED_KEY = 'dolphin-push-token';

if (Platform.OS === 'android' || Platform.OS === 'ios') {
  setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

/** Set up with the push credentials. Without it no message could ever arrive. */
const projectId: string | undefined =
  Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;

/** Only a real phone gets messages while the app is closed. */
export const CAN_NOTIFY =
  (Platform.OS === 'android' || Platform.OS === 'ios') && Device.isDevice && Boolean(projectId);

/** Whether Dolphin may show messages, and whether the system would still ask the user. */
export async function notificationAccess(): Promise<{ isAllowed: boolean; canAsk: boolean }> {
  const { granted, canAskAgain } = await getPermissionsAsync();
  return { isAllowed: granted, canAsk: canAskAgain };
}

/** Has the system ask the user, and says whether they agreed. It asks only once or twice, so say why first. */
export async function askForNotifications(): Promise<boolean> {
  // Android 13 does not ask before there is a channel.
  await openChannel();
  return (await requestPermissionsAsync()).granted;
}

async function openChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await setNotificationChannelAsync('reminders', {
    name: 'Reminders & Tasks',
    importance: AndroidImportance.HIGH,
  });
}

/** Tells the server where this phone gets its messages, if the user allows them. It never asks. */
export async function syncPushNotifications(userId: string): Promise<void> {
  if (!CAN_NOTIFY) return;
  try {
    if (!(await notificationAccess()).isAllowed) return;
    await openChannel();
    const token = (await getExpoPushTokenAsync({ projectId })).data;
    // First, so that signing out in the meantime takes it back too.
    await SecureStore.setItemAsync(REGISTERED_KEY, JSON.stringify({ userId, token }));
    await registerPushToken(userId, token, Platform.OS as 'android' | 'ios');
  } catch (error) {
    console.warn(
      '[Notifications] Could not register push token:',
      error instanceof Error ? error.message : error,
    );
  }
}

/** Call it before the user signs out, or their reminders go on coming to this device. */
export async function stopPushNotifications(): Promise<void> {
  if (!CAN_NOTIFY) return;
  const saved = await SecureStore.getItemAsync(REGISTERED_KEY).catch(() => null);
  if (!saved) return;
  const { userId, token } = JSON.parse(saved) as { userId: string; token: string };
  await Promise.race([
    unregisterPushToken(userId, token)
      .then(() => SecureStore.deleteItemAsync(REGISTERED_KEY))
      .catch((error) => {
        console.warn(
          '[Notifications] Could not remove push token:',
          error instanceof Error ? error.message : error,
        );
      }),
    new Promise((resolve) => setTimeout(resolve, LONGEST_SIGN_OUT_MS)),
  ]);
}
