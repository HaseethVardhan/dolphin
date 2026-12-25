import { Pressable, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { EASE_OUT } from '@/components/ui/motion';
import { cn, FOCUS_RING } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';

interface SegmentedProps<Value extends string> {
  label: string;
  options: { value: Value; label: string }[];
  value: Value;
  onChange: (value: Value) => void;
}

/** One of a few choices. The thumb slides to the one that is picked. */
export function Segmented<Value extends string>({
  label,
  options,
  value,
  onChange,
}: SegmentedProps<Value>) {
  const isMotionReduced = useReducedMotion();
  const index = options.findIndex((option) => option.value === value);

  return (
    <View aria-label={label} role="radiogroup" className="rounded-full bg-muted p-1">
      <View className="flex-row">
        <Animated.View
          style={[
            { position: 'absolute', top: 0, bottom: 0, left: 0, width: `${100 / options.length}%` },
            { transform: [{ translateX: `${index * 100}%` }] },
            !isMotionReduced && {
              transitionProperty: 'transform',
              transitionDuration: '260ms',
              transitionTimingFunction: EASE_OUT,
            },
          ]}>
          <View className="flex-1 rounded-full border border-border bg-card shadow-thumb" />
        </Animated.View>
        {options.map((option) => (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: option.value === value }}
            hitSlop={{ top: 6, bottom: 6 }}
            onPress={() => onChange(option.value)}
            className={cn('h-8 flex-1 items-center justify-center rounded-full', FOCUS_RING)}>
            <Text variant="label" tone={option.value === value ? 'default' : 'soft'}>
              {option.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
