import { useEffect, useState } from 'react';
import { AppState, Linking, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import {
  askForNotifications,
  CAN_NOTIFY,
  notificationAccess,
  syncPushNotifications,
} from '@/lib/notifications';

/** Only there while notifications are off, for those who said no at first and want them now. */
export function NotificationsCard({ userId }: { userId: string }) {
  const [access, setAccess] = useState<{ isAllowed: boolean; canAsk: boolean } | null>(null);

  const isAllowed = access?.isAllowed;

  useEffect(() => {
    if (!CAN_NOTIFY) return;
    const look = () => void notificationAccess().then(setAccess).catch(console.warn);
    look();
    // They may come back from the settings of the phone.
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') look();
    });
    return () => appState.remove();
  }, []);

  useEffect(() => {
    if (isAllowed) void syncPushNotifications(userId);
  }, [isAllowed, userId]);

  async function turnOn() {
    if (!access?.canAsk) return Linking.openSettings();
    await askForNotifications();
    setAccess(await notificationAccess());
  }

  if (!access || isAllowed) return null;
  return (
    <View className="flex-row items-center gap-4 rounded-[20px] border border-border bg-card p-4">
      <View className="flex-1">
        <Text variant="title">Notifications</Text>
        <Text variant="small" tone="soft">
          Hear about reminders while the app is closed.
        </Text>
      </View>
      <Button title="Turn on" onPress={() => void turnOn().catch(console.warn)} />
    </View>
  );
}
