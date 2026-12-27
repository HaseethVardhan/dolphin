import { type ComponentRef, type ReactNode, type Ref, useState } from 'react';
import { Pressable, type PressableProps, View, type ViewStyle } from 'react-native';
import Animated, { cubicBezier, linear, useReducedMotion } from 'react-native-reanimated';

import { cn } from '@/components/ui/styles';

export const EASE_OUT = cubicBezier(0.22, 1, 0.36, 1);
/** For something that slides or grows a long way. */
export const EASE_DRAWER = cubicBezier(0.32, 0.72, 0, 1);
/** For something that grows again and again. */
const EASE_GENTLE = cubicBezier(0.4, 0.1, 0.3, 1);
export const SPRING = linear(
  0, 0.052, 0.172, 0.32, 0.47, 0.607, 0.723, 0.817, 0.888, 0.939, 0.975, 0.998, 1.011, 1.018, 1.02,
  1.019, 1.017, 1.014, 1.011, 1.008, 1.006, 1.004, 1.002, 1,
);

const SWAP = { from: { opacity: 0, transform: [{ scale: 0.7 }] } };
const TRAVEL = {
  '0%': { opacity: 0, transform: [{ translateX: 0 }] },
  '20%': { opacity: 1 },
  '78%': { opacity: 1 },
  '100%': { opacity: 0, transform: [{ translateX: 11 }] },
};

interface AppearProps {
  children: ReactNode;
  className?: string;
  delay?: number;
  distance?: number;
}

/** Rises into place once, when it is first shown. */
export function Appear({ children, className, delay = 0, distance = 8 }: AppearProps) {
  const isMotionReduced = useReducedMotion();

  return (
    <Animated.View
      style={
        !isMotionReduced && {
          animationName: { from: { opacity: 0, transform: [{ translateY: distance }] } },
          animationDuration: '420ms',
          animationDelay: `${delay}ms`,
          animationFillMode: 'backwards',
          animationTimingFunction: EASE_OUT,
        }
      }>
      <View className={className}>{children}</View>
    </Animated.View>
  );
}

/** Pops its content in again each time `id` changes, such as an icon that becomes a tick. */
export function Swap({ id, children }: { id: string; children: ReactNode }) {
  const isMotionReduced = useReducedMotion();
  const [firstId] = useState(id);
  const [hasChanged, setHasChanged] = useState(false);
  if (!hasChanged && id !== firstId) {
    setHasChanged(true);
  }

  return (
    <Animated.View
      key={id}
      style={
        hasChanged &&
        !isMotionReduced && {
          animationName: SWAP,
          animationDuration: '320ms',
          animationTimingFunction: SPRING,
        }
      }>
      {children}
    </Animated.View>
  );
}

interface RevealProps {
  children: ReactNode;
  /** Starts slowly too, for something that grows again and again. */
  isGentle?: boolean;
}

/** Makes room smoothly for something that appears or goes away. Render it even when empty. */
export function Reveal({ children, isGentle = false }: RevealProps) {
  const isMotionReduced = useReducedMotion();
  const [height, setHeight] = useState<number>();

  return (
    <Animated.View
      style={[
        { height, overflow: 'hidden' },
        !isMotionReduced && {
          transitionProperty: 'height',
          transitionDuration: '320ms',
          transitionTimingFunction: isGentle ? EASE_GENTLE : EASE_OUT,
        },
      ]}>
      <View
        className={height === undefined ? undefined : 'absolute left-0 right-0 top-0'}
        onLayout={({ nativeEvent }) => setHeight(nativeEvent.layout.height)}>
        {children}
      </View>
    </Animated.View>
  );
}

interface LiquidPillProps {
  /** Which of the places it stands at, to know which way it goes. */
  index: number;
  axis: 'x' | 'y';
  /** How far it is from both ends of its track. */
  start: number | `${number}%`;
  end: number | `${number}%`;
  children: ReactNode;
}

/**
 * Marks one place in a row, and flows to the next: the edge in front goes first and the one behind
 * catches up, so it stretches on the way.
 */
export function LiquidPill({ index, axis, start, end, children }: LiquidPillProps) {
  const isMotionReduced = useReducedMotion();
  const [lastIndex, setLastIndex] = useState(index);
  const [isForward, setIsForward] = useState(true);
  if (index !== lastIndex) {
    setLastIndex(index);
    setIsForward(index > lastIndex);
  }
  const across = axis === 'x' ? { top: 0, bottom: 0 } : { left: 0, right: 0 };
  const along = axis === 'x' ? { left: start, right: end } : { top: start, bottom: end };

  return (
    <Animated.View
      style={[
        { position: 'absolute' },
        across,
        along,
        !isMotionReduced && {
          transitionProperty: axis === 'x' ? ['left', 'right'] : ['top', 'bottom'],
          transitionDuration: isForward ? ['460ms', '240ms'] : ['240ms', '460ms'],
          transitionTimingFunction: isForward ? [SPRING, EASE_OUT] : [EASE_OUT, SPRING],
        },
      ]}>
      {children}
    </Animated.View>
  );
}

interface PressProps extends Omit<PressableProps, 'children' | 'className' | 'style'> {
  children: ReactNode;
  /** Layout, corners and the focus ring. */
  className?: string;
  /** What is seen, and what moves. */
  surfaceClassName?: string;
  surfaceStyle?: ViewStyle;
  pressedScale?: number;
  ref?: Ref<ComponentRef<typeof Pressable>>;
}

/** Sinks fast when touched, and rises back on a spring. */
export function Press({
  children,
  className,
  surfaceClassName,
  surfaceStyle,
  pressedScale = 0.975,
  ...props
}: PressProps) {
  const isMotionReduced = useReducedMotion();

  return (
    <Pressable className={cn('touch-area', className)} {...props}>
      {({ pressed }) => (
        <Animated.View
          style={
            !isMotionReduced && {
              transform: [{ scale: pressed ? pressedScale : 1 }],
              transitionProperty: 'transform',
              transitionDuration: pressed ? '70ms' : '420ms',
              transitionTimingFunction: pressed ? EASE_OUT : SPRING,
            }
          }>
          <View className={cn(surfaceClassName, pressed && 'opacity-90')} style={surfaceStyle}>
            {children}
          </View>
        </Animated.View>
      )}
    </Pressable>
  );
}

/** Our loading mark: something on its way from one place to another. */
export function TravelDot({ className = 'bg-foreground' }: { className?: string }) {
  const isMotionReduced = useReducedMotion();

  return (
    <View aria-hidden className="size-4 justify-center">
      <View className={cn('mx-0.5 h-[1.5px] rounded-full opacity-30', className)} />
      <Animated.View
        style={[
          { position: 'absolute', left: 0 },
          !isMotionReduced && {
            animationName: TRAVEL,
            animationDuration: '1150ms',
            animationIterationCount: 'infinite',
            animationTimingFunction: cubicBezier(0.65, 0, 0.35, 1),
          },
        ]}>
        <View className={cn('size-1 rounded-full', className)} />
      </Animated.View>
    </View>
  );
}
