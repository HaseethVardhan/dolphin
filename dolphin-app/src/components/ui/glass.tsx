import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useUniwind } from 'uniwind';

import { cn } from '@/components/ui/styles';

const HAS_GLASS = isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

export interface GlassProps {
  radius: number;
  isFocused: boolean;
  children: ReactNode;
}

/** Apple's own glass where the system has it. Android and older iPhones get a quiet card. */
export function Glass({ radius, isFocused, children }: GlassProps) {
  const { theme } = useUniwind();

  if (HAS_GLASS) {
    return (
      <GlassView
        colorScheme={theme === 'dark' ? 'dark' : 'light'}
        isInteractive
        style={{ borderRadius: radius, borderCurve: 'continuous' }}>
        {children}
      </GlassView>
    );
  }
  return (
    <View
      className={cn(
        'border bg-card shadow-dock',
        isFocused ? 'border-border-strong' : 'border-border',
      )}
      style={{ borderRadius: radius }}>
      {children}
    </View>
  );
}
