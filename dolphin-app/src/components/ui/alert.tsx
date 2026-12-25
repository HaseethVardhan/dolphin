import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Icon } from '@/components/ui/icon';
import { Appear } from '@/components/ui/motion';
import { cn } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';
import type { Message } from '@/lib/message';

const TONES = {
  success: { surface: 'bg-success-surface', mark: 'bg-success', icon: 'check' },
  destructive: { surface: 'bg-destructive-surface', mark: 'bg-destructive', icon: 'bang' },
} as const;

interface AlertProps {
  tone: keyof typeof TONES;
  message: Message;
  action?: ReactNode;
}

/** Says what happened, then what to do about it. */
export function Alert({ tone, message, action }: AlertProps) {
  const { surface, mark, icon } = TONES[tone];

  return (
    <Appear distance={4}>
      <View
        accessibilityRole="alert"
        className={cn('gap-3.5 rounded-xl p-4 md:flex-row md:items-center', surface)}>
        <View className="flex-row gap-3 md:flex-1">
          <View className={cn('size-5 items-center justify-center rounded-full', mark)}>
            <Icon name={icon} size={12} className="text-card" />
          </View>
          <View className="flex-1 gap-0.5">
            <Text variant="label">{message.title}</Text>
            {message.advice ? (
              <Text variant="small" tone="soft">
                {message.advice}
              </Text>
            ) : null}
          </View>
        </View>
        {action ? <View className="flex-row pl-8 md:pl-0">{action}</View> : null}
      </View>
    </Appear>
  );
}
