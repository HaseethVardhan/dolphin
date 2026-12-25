import { View } from 'react-native';

import { Text } from '@/components/ui/text';

export function Avatar({ email }: { email: string }) {
  return (
    <View className="size-7 items-center justify-center rounded-full bg-primary">
      <Text variant="initial" tone="onPrimary">
        {email.charAt(0).toUpperCase()}
      </Text>
    </View>
  );
}
