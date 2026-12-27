import { Pressable, View } from 'react-native';

import { LiquidPill } from '@/components/ui/motion';
import { pressOnSpace } from '@/components/ui/press-on-space';
import { cn, FOCUS_RING } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';

interface SegmentedProps<Value extends string> {
  label: string;
  options: { value: Value; label: string }[];
  value: Value;
  onChange: (value: Value) => void;
}

/** One of a few choices. The thumb flows to the one that is picked. */
export function Segmented<Value extends string>({
  label,
  options,
  value,
  onChange,
}: SegmentedProps<Value>) {
  const index = options.findIndex((option) => option.value === value);

  return (
    <View aria-label={label} role="radiogroup" className="rounded-full bg-muted p-1">
      <View className="flex-row">
        <LiquidPill
          index={index}
          axis="x"
          start={`${(100 / options.length) * index}%`}
          end={`${(100 / options.length) * (options.length - 1 - index)}%`}>
          <View className="flex-1 rounded-full border border-border bg-card shadow-thumb" />
        </LiquidPill>
        {options.map((option) => (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            aria-checked={option.value === value}
            hitSlop={{ top: 6, bottom: 6 }}
            onPress={() => onChange(option.value)}
            {...pressOnSpace(() => onChange(option.value))}
            className={cn('touch-area h-8 flex-1 items-center justify-center rounded-full', FOCUS_RING)}>
            <Text variant="label" tone={option.value === value ? 'default' : 'soft'}>
              {option.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
