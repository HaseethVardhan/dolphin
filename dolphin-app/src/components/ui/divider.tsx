import { View } from 'react-native';

import { Text } from '@/components/ui/text';

/** A line across, with a word in the middle. */
export function Divider({ label }: { label: string }) {
  return (
    <View className="flex-row items-center gap-3">
      <View className="h-px flex-1 bg-border" />
      <Text variant="note" tone="soft">
        {label}
      </Text>
      <View className="h-px flex-1 bg-border" />
    </View>
  );
}
