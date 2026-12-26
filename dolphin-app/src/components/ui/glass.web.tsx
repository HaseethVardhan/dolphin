import { View } from 'react-native';

import type { GlassProps } from '@/components/ui/glass';
import { cn } from '@/components/ui/styles';

/** Frosted: what scrolls behind it shows through, softly. */
export function Glass({ radius, isFocused, children }: GlassProps) {
  return (
    <View
      className={cn(
        'border bg-card/75 shadow-dock backdrop-blur-xl backdrop-saturate-150 transition-[border-color] duration-200',
        isFocused ? 'border-border-strong' : 'border-border',
      )}
      style={{ borderRadius: radius }}>
      {children}
    </View>
  );
}
