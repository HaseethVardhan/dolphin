import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, {
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
} from 'react-native-reanimated';

import { cn } from '@/components/ui/styles';

const FRAME_MS = 1_000 / 30;
/** They rise with a voice at once, and fall slower than the voice does. */
const RISE = 0.5;
const FALL = 0.16;
const HEIGHT = 16;
/** How much each one goes along, so that they do not move as one. */
const BARS = [0.55, 1, 0.75, 0.45];

interface VoiceBarsProps {
  /** How loud whoever speaks is right now, from 0 to 1. */
  getLevel: () => number;
  className: string;
}

/** Shows that someone is heard, whoever it is. */
export function VoiceBars({ getLevel, className }: VoiceBarsProps) {
  const level = useSharedValue(0);
  const isMotionReduced = useReducedMotion();

  useEffect(() => {
    if (isMotionReduced) return level.set(0.4);
    let last = 0;
    let request = requestAnimationFrame(function look(now) {
      request = requestAnimationFrame(look);
      if (now - last < FRAME_MS - 4) return;
      last = now;
      const [before, next] = [level.get(), getLevel()];
      level.set(before + (next - before) * (next > before ? RISE : FALL));
    });
    return () => cancelAnimationFrame(request);
  }, [getLevel, isMotionReduced, level]);

  return (
    <View aria-hidden className="flex-row items-center gap-[2.5px]" style={{ height: HEIGHT }}>
      {BARS.map((reach, index) => (
        <Bar key={index} level={level} reach={reach} className={className} />
      ))}
    </View>
  );
}

function Bar({ level, reach, className }: { level: SharedValue<number>; reach: number; className: string }) {
  const style = useAnimatedStyle(() => ({ transform: [{ scaleY: 0.2 + 0.8 * level.get() * reach }] }));

  return (
    <Animated.View style={style}>
      <View className={cn('w-[2.5px] rounded-full', className)} style={{ height: HEIGHT }} />
    </Animated.View>
  );
}
