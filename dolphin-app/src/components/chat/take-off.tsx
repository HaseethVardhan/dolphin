import { type ReactNode, useState } from 'react';
import { type FlatList, View } from 'react-native';
import Animated, { linear, useReducedMotion } from 'react-native-reanimated';

import { BUBBLE, BUBBLE_PLACE, FADE_MS, RISE, START_SCALE } from '@/components/chat/rise';
import { EASE_OUT } from '@/components/ui/motion';
import { springPoints } from '@/lib/spring';

/** Only the web looks for it. See `take-off.web.tsx`. */
export const SEND_BUTTON_ID = undefined;

/** From the end of the message box to its button. */
const BUTTON_INSET = 7;
/**
 * The bottom of the button, below the place where a new row starts before the list has scrolled: 12 over
 * the message box, 8 in it, and the button of 36. The gap of rows is as wide as the space at the end of
 * the list, so neither counts.
 */
const BUTTON_BOTTOM = 56;
const SOFT_SPRING = linear(...springPoints(RISE.damping));

export interface TakeOffProps {
  /** How far below its place the message starts, on top of what the list scrolls. */
  getDrop: () => number;
  children: ReactNode;
}

/**
 * The message rises from under the send button and grows to its size on the way. It is one movement,
 * together with the chat that makes room for it, so nothing looks thrown.
 */
export function TakeOff({ getDrop, children }: TakeOffProps) {
  const isMotionReduced = useReducedMotion();
  const [rise, setRise] = useState<number | null>(null);

  return (
    <View
      onLayout={({ nativeEvent }) => {
        const { height } = nativeEvent.layout;
        // A tall message is already low enough, and must never come from above its place.
        setRise((known) => known ?? Math.max(0, BUTTON_BOTTOM + getDrop() - height));
      }}
      className={BUBBLE_PLACE}>
      <Animated.View
        className={BUBBLE}
        style={[
          { borderCurve: 'continuous', transformOrigin: 'bottom right' },
          // Out of sight until it is known how far there is to go.
          !isMotionReduced &&
            (rise === null
              ? { opacity: 0 }
              : {
                  animationName: [
                    {
                      '0%': {
                        transform: [
                          { translateX: -BUTTON_INSET },
                          { translateY: rise },
                          { scale: START_SCALE },
                        ],
                      },
                      '100%': { transform: [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }] },
                    },
                    { '0%': { opacity: 0 }, '100%': { opacity: 1 } },
                  ],
                  animationDuration: [`${RISE.duration}ms`, `${FADE_MS}ms`],
                  animationTimingFunction: [SOFT_SPRING, EASE_OUT],
                  animationFillMode: 'backwards',
                }),
        ]}>
        {children}
      </Animated.View>
    </View>
  );
}

type List = Pick<FlatList, 'getScrollableNode' | 'getScrollResponder'>;

export interface Glide {
  /** Goes on to the end of the list, which may have moved. False when the glide is over. */
  follow: () => boolean;
  /** Whether the list is where the glide has put it, and not where the user has scrolled it. */
  isAt: (offset: number) => boolean;
}

/** The system moves the list here. It is only asked to glide, and not to jump, while a message rises. */
export function glideToEnd(list: List, _onEnd: () => void): Glide | null {
  const end = Date.now() + RISE.duration;
  return {
    follow: () => {
      if (Date.now() >= end) return false;
      list.getScrollResponder()?.scrollToEnd({ animated: true });
      return true;
    },
    isAt: () => false,
  };
}

const SMALL_STEP = 12;

/**
 * Goes to `offset`, or to the end of the list, when it has grown by `added`. A few pixels are something
 * that grows softly by itself, and need no movement of their own.
 */
export function easeTo(list: List, offset: number | null, added: number): void {
  const animated = added > SMALL_STEP;
  const view = list.getScrollResponder();
  if (offset === null) view?.scrollToEnd({ animated });
  else view?.scrollTo({ y: offset, animated });
}
