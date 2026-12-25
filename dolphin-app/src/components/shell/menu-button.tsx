import { View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { EASE_OUT, Press } from '@/components/ui/motion';
import { cn, FOCUS_RING_INSET, HOVER } from '@/components/ui/styles';

export const MENU_BUTTON = 40;

interface MenuButtonProps {
  isOpen: boolean;
  onPress: () => void;
}

/** Two lines that cross when the menu is open. */
export function MenuButton({ isOpen, onPress }: MenuButtonProps) {
  return (
    <Press
      accessibilityLabel={isOpen ? 'Close menu' : 'Open menu'}
      accessibilityRole="button"
      accessibilityState={{ expanded: isOpen }}
      hitSlop={6}
      onPress={onPress}
      pressedScale={0.9}
      className={cn('rounded-full', FOCUS_RING_INSET)}
      surfaceClassName={cn(
        'size-10 items-center justify-center rounded-full web:hover:bg-accent',
        HOVER,
      )}>
      <Line isCrossed={isOpen} side={-1} />
      <Line isCrossed={isOpen} side={1} />
    </Press>
  );
}

function Line({ isCrossed, side }: { isCrossed: boolean; side: 1 | -1 }) {
  const isMotionReduced = useReducedMotion();

  return (
    <Animated.View
      style={[
        { position: 'absolute' },
        {
          transform: isCrossed
            ? [{ translateY: 0 }, { rotate: `${side * 45}deg` }]
            : [{ translateY: side * 2.75 }, { rotate: '0deg' }],
        },
        !isMotionReduced && {
          transitionProperty: 'transform',
          transitionDuration: '320ms',
          transitionTimingFunction: EASE_OUT,
        },
      ]}>
      <View className="h-[1.5px] w-3.5 rounded-full bg-foreground" />
    </Animated.View>
  );
}
