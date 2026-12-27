import { type ReactNode, useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { useCSSVariable } from 'uniwind';

import { FadeIn } from '@/components/chat/fade-in';
import { SmallDolphin } from '@/components/dolphin/small-dolphin';
import { Text } from '@/components/ui/text';
import { LEAVE_MS } from '@/hooks/use-seated';
import { STILL_THINKING, THINKING } from '@/lib/chat/labels';

/** Something shorter than this is over before anyone could read about it. */
const WORTH_SAYING_MS = 750;
const SHEEN_MS = 2400;
const SWIM_MS = 1500;
const SWIM = {
  '0%': { transform: [{ translateY: 1.5 }, { rotate: '7deg' }] },
  '50%': { transform: [{ translateY: -1.5 }, { rotate: '-9deg' }] },
  '100%': { transform: [{ translateY: 1.5 }, { rotate: '7deg' }] },
};

interface ActivityProps {
  /** What Dolphin is doing. */
  label: string;
  isLeaving?: boolean;
  /** What it lies on. The light that runs over the words is made of this colour. */
  surface?: 'background' | 'card';
}

/**
 * A small Dolphin that says what it is doing. It comes and goes by fading, and never travels: whatever
 * moves next to a bubble that comes in looks like a mistake.
 */
export function Activity({ label, isLeaving = false, surface = 'background' }: ActivityProps) {
  const isMotionReduced = useReducedMotion();
  const words = useWords(label);

  return (
    <Animated.View
      style={[
        { opacity: isLeaving ? 0 : 1 },
        !isMotionReduced && {
          transitionProperty: 'opacity',
          transitionDuration: `${LEAVE_MS}ms`,
        },
      ]}>
      <View className="h-9 flex-row items-center gap-2 pl-1.5">
        <Animated.View
          style={
            !isMotionReduced && {
              animationName: SWIM,
              animationDuration: `${SWIM_MS}ms`,
              animationIterationCount: 'infinite',
              animationTimingFunction: 'ease-in-out',
            }
          }>
          <SmallDolphin width={34} className="text-foreground" />
        </Animated.View>
        {words === null ? null : (
          <View className="shrink">
            {/* New words begin when the old ones are gone, so they never lie over each other. */}
            <FadeIn key={words}>
              <Sheen surface={surface}>
                <Text variant="small" numberOfLines={1}>
                  {words}
                </Text>
              </Sheen>
            </FadeIn>
          </View>
        )}
      </View>
    </Animated.View>
  );
}

/**
 * A light that runs over the words. It is a veil in the colour of what is behind them, with a gap that
 * moves, because letters cannot be filled with a gradient in the apps. They have to be easy to read under it.
 */
function Sheen({ surface, children }: { surface: 'background' | 'card'; children: ReactNode }) {
  const isMotionReduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const color = String(useCSSVariable(`--color-${surface}`));
  const [veil, gap] =
    Platform.OS === 'web'
      ? [`color-mix(in srgb, var(--color-${surface}) 35%, transparent)`, 'transparent']
      : [`${color}59`, `${color}00`];

  return (
    <View
      className="overflow-hidden"
      onLayout={({ nativeEvent }) => setWidth(Math.ceil(nativeEvent.layout.width))}>
      {children}
      {width > 0 && !isMotionReduced ? (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 0,
            width: width * 3,
            animationName: {
              from: { transform: [{ translateX: -2 * width }] },
              to: { transform: [{ translateX: 0 }] },
            },
            animationDuration: `${SHEEN_MS}ms`,
            animationIterationCount: 'infinite',
            animationTimingFunction: 'linear',
          }}>
          <View
            className="flex-1"
            style={{
              backgroundImage: `linear-gradient(to right, ${veil} 36%, ${gap} 50%, ${veil} 64%)`,
            }}
          />
        </Animated.View>
      ) : null}
    </View>
  );
}

/**
 * The words for what is going on, once it has gone on for a moment. Until then the ones before stay, so
 * a quick reply shows no more than it has to. Thinking that takes long says that it goes on.
 */
function useWords(label: string): string | null {
  const [words, setWords] = useState<string | null>(null);

  useEffect(() => {
    const later = label === THINKING ? STILL_THINKING : [{ afterMs: WORTH_SAYING_MS, label }];
    const timers = later.map(({ afterMs, label: next }) =>
      setTimeout(() => setWords(next), afterMs),
    );
    return () => timers.forEach(clearTimeout);
  }, [label]);

  return words;
}
