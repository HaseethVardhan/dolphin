import { useEffect } from 'react';
import type { ColorValue } from 'react-native';
import Animated, {
  type SharedValue,
  useAnimatedProps,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { withUniwind } from 'uniwind';

import { COLUMNS, DOT_SIZES, drawDolphin, REST, ROWS } from '@/components/dolphin/body';
import { createSwimmer, type Mood, startTrick, swim } from '@/components/dolphin/swim';
import { usePreference } from '@/lib/preferences';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const STILL = drawDolphin(REST);
const FRAME_MS = 1000 / 30;
/** A longer gap means that the app was away, and Dolphin goes on from where it was. */
const LONGEST_STEP_MS = 50;

export interface DolphinProps {
  width: number;
  mood: Mood;
  /** Does something for fun each time this goes up. */
  tricks: number;
}

/** Runs on the UI thread, so it stays smooth while a reply is shown. */
export function Dolphin({ width, mood, tricks }: DolphinProps) {
  const dots = useSharedValue(STILL);
  const swimmer = useSharedValue(createSwimmer());
  const currentMood = useSharedValue(mood);
  const waited = useSharedValue(0);
  const isMotionReduced = useReducedMotion();
  const isLively = usePreference('isDolphinLively');
  const isStill = isMotionReduced || !isLively;

  const frames = useFrameCallback(({ timeSincePreviousFrame }) => {
    const wait = waited.get() + (timeSincePreviousFrame ?? 0);
    if (wait < FRAME_MS - 4) return waited.set(wait);
    const seconds = Math.min(wait, LONGEST_STEP_MS) / 1000;
    waited.set(0);
    swimmer.modify((current) => {
      'worklet';
      dots.set(drawDolphin(swim(current, seconds, currentMood.get()), current.drops));
      return current;
    }, false);
  }, false);

  useEffect(() => {
    currentMood.set(mood);
  }, [currentMood, mood]);

  useEffect(() => {
    if (tricks === 0) return;
    swimmer.modify((current) => {
      'worklet';
      startTrick(current);
      return current;
    }, false);
  }, [swimmer, tricks]);

  useEffect(() => {
    frames.setActive(!isStill);
    if (isStill) dots.set(STILL);
  }, [dots, frames, isStill]);

  return (
    <Svg
      aria-hidden
      width={width}
      height={(width * ROWS) / COLUMNS}
      viewBox={`0 0 ${COLUMNS} ${ROWS}`}
      fill="none">
      {DOT_SIZES.map((size, index) => (
        <Dots key={size} className="text-foreground" dots={dots} index={index} size={size} />
      ))}
    </Svg>
  );
}

interface DotsProps {
  dots: SharedValue<string[]>;
  index: number;
  size: number;
  color?: ColorValue;
}

const Dots = withUniwind(
  function Dots({ dots, index, size, color }: DotsProps) {
    const animatedProps = useAnimatedProps(() => ({ d: dots.get()[index] }));

    return (
      <AnimatedPath
        animatedProps={animatedProps}
        stroke={color}
        strokeLinecap="round"
        strokeWidth={size}
      />
    );
  },
  { color: { fromClassName: 'className', styleProperty: 'color' } },
);
