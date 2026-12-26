import { type ReactNode, useState } from 'react';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { EASE_OUT } from '@/components/ui/motion';

/** Runs without the app's code, so it stays smooth while the app is busy. */
export function FadeIn({ delay = 0, children }: { delay?: number; children: ReactNode }) {
  const isMotionReduced = useReducedMotion();
  const [firstDelay] = useState(delay);

  return (
    <Animated.View
      style={
        !isMotionReduced && {
          animationName: { from: { opacity: 0 }, to: { opacity: 1 } },
          animationDuration: '260ms',
          animationDelay: `${firstDelay}ms`,
          animationFillMode: 'backwards',
          animationTimingFunction: EASE_OUT,
        }
      }>
      {children}
    </Animated.View>
  );
}
