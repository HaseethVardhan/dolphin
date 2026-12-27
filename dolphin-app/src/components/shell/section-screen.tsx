import type { ReactNode } from 'react';
import { Platform, ScrollView, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useStageHeight } from '@/components/shell/dolphin-stage';
import { PageTitle } from '@/components/page-title';
import { Text } from '@/components/ui/text';

interface SectionScreenProps {
  title: string;
  intro: string;
  children: ReactNode;
}

export function SectionScreen({ title, intro, children }: SectionScreenProps) {
  const insets = useSafeAreaInsets();
  const stageHeight = useStageHeight();

  return (
    <View role="main" className="flex-1">
      <PageTitle>{`${title} · Dolphin`}</PageTitle>
      <ScrollView
        // What gets the focus must not stay behind Dolphin, which lies over the page.
        style={Platform.OS === 'web' && ({ scrollPaddingTop: stageHeight } as ViewStyle)}
        contentContainerClassName="w-full max-w-xl gap-8 self-center px-5"
        contentContainerStyle={{
          paddingTop: stageHeight + 28,
          paddingBottom: Math.max(insets.bottom, 16) + 32,
        }}
        keyboardShouldPersistTaps="handled">
        <View className="gap-1">
          <Text accessibilityRole="header" variant="display">
            {title}
          </Text>
          <Text tone="soft">{intro}</Text>
        </View>
        {children}
      </ScrollView>
    </View>
  );
}
