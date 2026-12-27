import { useState } from 'react';
import { View } from 'react-native';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { turnOnNotifications, useNotifications } from '@/hooks/use-notifications';
import { type Message, messageOf } from '@/lib/message';

/**
 * Beside what is planned, where it is clear what notifications are good for. Only for someone who has never been
 * asked on this device: who said no, or turned them off, is left alone.
 */
export function NotificationsHint({ userId }: { userId: string }) {
  const { access } = useNotifications();
  const [error, setError] = useState<Message | null>(null);

  if (error) return <Alert tone="destructive" message={error} />;
  if (access !== 'ask') return null;

  async function turnOn() {
    try {
      await turnOnNotifications(userId);
    } catch (cause) {
      setError(messageOf('Notifications could not be turned on', cause));
    }
  }

  return (
    <View className="flex-row items-center gap-4 rounded-[20px] bg-muted py-3 pl-4 pr-3">
      <Text variant="small" tone="soft" className="flex-1">
        Dolphin can notify you when one is due.
      </Text>
      <Button title="Turn on" onPress={() => void turnOn()} />
    </View>
  );
}
