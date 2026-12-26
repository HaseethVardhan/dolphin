import { View } from 'react-native';

import { Text } from '@/components/ui/text';

export function Avatar({ email }: { email: string }) {
  return (
    <View className="size-8 items-center justify-center rounded-full border border-border-strong">
      <Text variant="initial" tone="soft">
        {email.charAt(0).toUpperCase()}
      </Text>
    </View>
  );
}
