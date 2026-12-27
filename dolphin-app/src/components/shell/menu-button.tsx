import type { ComponentRef, Ref } from 'react';
import { View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { EASE_OUT, Press } from '@/components/ui/motion';
import { cn, FOCUS_RING_INSET, HOVER } from '@/components/ui/styles';

export const MENU_BUTTON = 40;
const LINE = 14;

interface MenuButtonProps {
  isOpen: boolean;
  /** `cross` asks to be closed. `quiet` only draws one line in, beside a menu that can stay. */
  look?: 'cross' | 'quiet';
  onPress: () => void;
  ref?: Ref<ComponentRef<typeof View>>;
}

export function MenuButton({ isOpen, look = 'cross', onPress, ref }: MenuButtonProps) {
  return (
    <Press
      ref={ref}
      accessibilityLabel={isOpen ? 'Close menu' : 'Open menu'}
      accessibilityRole="button"
      // Unlike `accessibilityState`, the web knows this too.
      aria-expanded={isOpen}
      hitSlop={6}
      onPress={onPress}
      pressedScale={0.9}
      className={cn('rounded-full', FOCUS_RING_INSET)}
      surfaceClassName={cn(
        'size-10 items-center justify-center rounded-full web:hover:bg-accent',
        HOVER,
      )}>
      <Line side={-1} isOpen={isOpen} look={look} />
      <Line side={1} isOpen={isOpen} look={look} />
    </Press>
  );
}

function Line({ side, isOpen, look }: { side: 1 | -1 } & Pick<MenuButtonProps, 'isOpen' | 'look'>) {
  const isMotionReduced = useReducedMotion();
  const isCrossed = isOpen && look === 'cross';
  const isShort = isOpen && look === 'quiet' && side === 1;

  return (
    <Animated.View
      style={[
        { position: 'absolute', left: (MENU_BUTTON - LINE) / 2, width: isShort ? LINE / 2 : LINE },
        {
          transform: isCrossed
            ? [{ translateY: 0 }, { rotate: `${side * 45}deg` }]
            : [{ translateY: side * 2.75 }, { rotate: '0deg' }],
        },
        !isMotionReduced && {
          transitionProperty: ['transform', 'width'],
          transitionDuration: '320ms',
          transitionTimingFunction: EASE_OUT,
        },
      ]}>
      <View className="h-[1.5px] rounded-full bg-soft-foreground" />
    </Animated.View>
  );
}
