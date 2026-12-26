import { useState } from 'react';
import { View } from 'react-native';

import { type Dock, DockedScrollView } from '@/components/keyboard/keyboard';
import { Icon } from '@/components/ui/icon';
import { Appear, Press } from '@/components/ui/motion';
import { cn, FOCUS_RING_INSET, HOVER } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';

const SUGGESTIONS = [
  { kind: 'Compare', text: 'Compare health insurance for my parents, both over 60, and tell me what to ask' },
  { kind: 'Plan', text: 'Mummy papa ke liye Jaipur ka 3 din ka plan banao, kam chalna pade' },
  { kind: 'Sort out', text: 'My landlord won’t return my deposit. Find the rules and write him a firm message' },
  { kind: 'Learn', text: 'Find free courses to learn Excel and turn them into a two-week plan' },
];

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 5 || hour >= 17) return 'Good evening.';
  return hour < 12 ? 'Good morning.' : 'Good afternoon.';
}

interface EmptyStateProps {
  isRoomy: boolean;
  /** Room to leave for Dolphin. */
  top: number;
  dock: Dock;
  onPick: (text: string) => void;
}

export function EmptyState({ isRoomy, top, dock, onPick }: EmptyStateProps) {
  const [title] = useState(greeting);
  const titleVariant = isRoomy ? 'displayLarge' : 'display';

  return (
    <DockedScrollView
      dock={dock}
      endSpace={24}
      isFilled
      contentContainerClassName={cn(
        'grow px-4 md:px-6',
        isRoomy ? 'justify-center gap-10' : 'justify-end gap-7',
      )}
      contentContainerStyle={{ paddingTop: top + 16 }}
      keyboardShouldPersistTaps="handled">
      <Appear>
        <Text accessibilityRole="header" variant={titleVariant}>
          {title}
        </Text>
        <Text variant={titleVariant} tone="muted">
          What needs doing?
        </Text>
      </Appear>
      <View className="border-b border-border">
        {SUGGESTIONS.map(({ kind, text }, index) => (
          <Appear key={text} delay={80 + index * 50}>
            <Press
              accessibilityRole="button"
              onPress={() => onPick(text)}
              pressedScale={0.99}
              className={cn('border-t border-border', FOCUS_RING_INSET)}
              surfaceClassName={cn(
                'min-h-[54px] flex-row items-center gap-4 py-3 web:hover:bg-accent',
                HOVER,
              )}>
              <Text variant="small" tone="soft" className="hidden w-[68px] md:flex">
                {kind}
              </Text>
              <Text className="flex-1">{text}</Text>
              <Icon name="arrowRight" className="mr-1 text-control" />
            </Press>
          </Appear>
        ))}
      </View>
    </DockedScrollView>
  );
}
