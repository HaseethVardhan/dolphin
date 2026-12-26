import { type ReactNode, useState } from 'react';
import { View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { EASE_OUT } from '@/components/ui/motion';
import { cn } from '@/components/ui/styles';

/** One on each side. */
const BORDERS = 2;
/** Far wider than anything in it, so that the next content is as wide as it wants while there is no room yet. */
const FREE = { position: 'absolute', top: 0, left: -400, right: -400, alignItems: 'center' } as const;

interface MorphProps {
  /** What is in it now. Another one makes it change its shape. */
  id: string;
  className?: string;
  children: ReactNode;
}

/** A small surface that flows from the size of one content to the size of the next, always centred. */
export function Morph({ id, className, children }: MorphProps) {
  const isMotionReduced = useReducedMotion();
  const [size, setSize] = useState<{ width: number; height: number }>();
  const [firstId] = useState(id);

  return (
    <Animated.View
      style={[
        size,
        !isMotionReduced && {
          transitionProperty: ['width', 'height'],
          transitionDuration: '380ms',
          transitionTimingFunction: EASE_OUT,
        },
      ]}>
      <View className={cn('overflow-hidden rounded-3xl border', size && 'flex-1', className)}>
        <View style={size && FREE}>
          <Animated.View
            key={id}
            onLayout={({ nativeEvent: { layout } }) => {
              const [width, height] = [layout.width + BORDERS, layout.height + BORDERS];
              setSize((known) =>
                known?.width === width && known.height === height ? known : { width, height },
              );
            }}
            style={[
              id !== firstId &&
                !isMotionReduced && {
                  animationName: { from: { opacity: 0 } },
                  animationDuration: '240ms',
                  animationDelay: '90ms',
                  animationFillMode: 'backwards' as const,
                  animationTimingFunction: EASE_OUT,
                },
            ]}>
            {children}
          </Animated.View>
        </View>
      </View>
    </Animated.View>
  );
}
