import { View } from 'react-native';

import { Icon } from '@/components/ui/icon';
import type { IconName } from '@/components/ui/icon-paths';
import { Swap } from '@/components/ui/motion';
import { cn } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';

const TONES = {
  neutral: { surface: 'bg-muted', text: 'soft', icon: 'text-soft-foreground' },
  pending: { surface: 'bg-pending-surface', text: 'pending', icon: 'text-pending' },
  success: { surface: 'bg-success-surface', text: 'success', icon: 'text-success' },
  warning: { surface: 'bg-warning-surface', text: 'warning', icon: 'text-warning' },
} as const;

export interface Status {
  label: string;
  icon: IconName;
  tone: keyof typeof TONES;
}

export function StatusBadge({ label, icon, tone }: Status) {
  const look = TONES[tone];

  return (
    <Swap id={label}>
      <View className={cn('h-6 flex-row items-center gap-1 rounded-md px-2', look.surface)}>
        <Icon name={icon} size={14} className={look.icon} />
        <Text accessibilityLiveRegion="polite" variant="status" tone={look.text}>
          {label}
        </Text>
      </View>
    </Swap>
  );
}
