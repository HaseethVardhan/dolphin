import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useStageHeight } from '@/components/shell/dolphin-stage';
import { PageTitle } from '@/components/page-title';
import { Icon } from '@/components/ui/icon';
import type { IconName } from '@/components/ui/icon-paths';
import { StatusBadge } from '@/components/ui/status-badge';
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

interface Plan {
  icon: IconName;
  title: string;
  detail: string;
}

/** What a part of Dolphin will do. It says plainly that none of it works yet. */
export function Plans({ plans, note }: { plans: Plan[]; note: string }) {
  return (
    <View className="gap-5">
      <View className="overflow-hidden rounded-[20px] border border-border bg-card">
        {plans.map(({ icon, title, detail }, index) => (
          <View key={title} className="flex-row gap-3.5 pl-4">
            <View className="pt-[17px]">
              <Icon name={icon} className="text-muted-foreground" />
            </View>
            <View className={index > 0 ? 'flex-1 border-t border-border py-3.5 pr-4' : 'flex-1 py-3.5 pr-4'}>
              <Text variant="title">{title}</Text>
              <Text variant="small" tone="soft">
                {detail}
              </Text>
            </View>
          </View>
        ))}
      </View>
      <View className="flex-row items-start gap-3">
        <StatusBadge icon="clock" label="Not ready yet" tone="neutral" />
        <Text variant="small" tone="soft" className="flex-1 pt-0.5">
          {note}
        </Text>
      </View>
    </View>
  );
}
