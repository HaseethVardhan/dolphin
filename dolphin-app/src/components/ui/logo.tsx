import { View } from 'react-native';

import { LogoMark } from '@/components/ui/logo-mark';
import { Text } from '@/components/ui/text';

export function Logo() {
  return (
    <View className="flex-row items-center gap-2.5">
      <LogoMark />
      <Text variant="wordmark">Dolphin</Text>
    </View>
  );
}
