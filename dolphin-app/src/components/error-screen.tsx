import { reloadAppAsync } from 'expo';
import type { ErrorBoundaryProps } from 'expo-router';
import { Platform, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';

/** Stands in for a page that could not be drawn. It relies on nothing that could be what broke. */
export function ErrorScreen({ retry }: ErrorBoundaryProps) {
  return (
    <View role="main" className="flex-1 items-center justify-center bg-background px-5">
      <View className="w-full max-w-[360px] gap-6">
        <View accessibilityRole="alert" className="gap-2">
          <Text accessibilityRole="header" variant="display">
            Something broke on this page
          </Text>
          <Text tone="soft">Your chat and your files are safe.</Text>
        </View>
        <View className="flex-row gap-2">
          <Button title="Try again" variant="primary" size="field" onPress={() => void retry()} />
          <Button
            title="Start again"
            variant="ghost"
            size="field"
            onPress={() => (Platform.OS === 'web' ? window.location.reload() : void reloadAppAsync())}
          />
        </View>
      </View>
    </View>
  );
}
