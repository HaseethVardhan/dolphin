import { View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { EASE_OUT } from '@/components/ui/motion';
import { cn } from '@/components/ui/styles';

/** How far along it is. The hello is not counted, because there is nothing to do in it. */
export function StepDashes({ at, of }: { at: number; of: number }) {
  const isMotionReduced = useReducedMotion();

  return (
    <View
      accessibilityLabel={`Step ${at} of ${of - 1}`}
      accessibilityRole="progressbar"
      aria-valuemin={1}
      aria-valuemax={of - 1}
      aria-valuenow={at}
      className="flex-row gap-1.5">
      {Array.from({ length: of - 1 }, (_, index) => (
        <Animated.View
          key={index}
          style={[
            { width: index + 1 === at ? 24 : 12 },
            !isMotionReduced && {
              transitionProperty: 'width',
              transitionDuration: '320ms',
              transitionTimingFunction: EASE_OUT,
            },
          ]}>
          <View
            className={cn('h-[3px] rounded-full', index < at ? 'bg-foreground' : 'bg-border-strong')}
          />
        </Animated.View>
      ))}
    </View>
  );
}
