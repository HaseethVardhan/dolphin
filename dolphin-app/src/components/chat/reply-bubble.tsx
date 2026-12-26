import { memo, type ReactNode, useState } from 'react';
import { View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { RichText } from '@/components/chat/rich-text';
import { CARD_PLACE, REPLY_BUBBLE, REPLY_PLACE } from '@/components/chat/rise';
import { EASE_OUT, Reveal } from '@/components/ui/motion';
import { cn } from '@/components/ui/styles';
import { RevealClock, useReveal } from '@/hooks/use-reveal';
import type { Bubble } from '@/lib/chat/bubbles';
import type { Cascade } from '@/lib/chat/cascade';

interface ReplyBubbleProps extends Pick<Bubble, 'kind' | 'text' | 'isWhole'> {
  /** The last one points to who said it. */
  isLast: boolean;
  /** Says when it may be seen. Without it, it has always been there. */
  cascade: Cascade | null;
  /** What stands beside it. */
  children?: ReactNode;
}

/** One thing that Dolphin says. It comes in whole, and only a long one goes on growing. */
export const ReplyBubble = memo(function ReplyBubble({
  kind,
  text,
  isWhole,
  isLast,
  cascade,
  children,
}: ReplyBubbleProps) {
  const { shown, isRevealing, now } = useReveal(text, isWhole);
  // One that grows has its full width from the start, or it would get wider with every other word.
  const [isWide] = useState(!isWhole);
  const words = (
    <RevealClock value={now}>
      <RichText
        text={text.slice(0, shown)}
        isGrowing={!isWhole || shown < text.length}
        isFresh={isRevealing}
      />
    </RevealClock>
  );

  return (
    <View
      className={cn(kind === 'words' ? REPLY_PLACE : CARD_PLACE, isWide && 'w-full self-stretch')}>
      <Enter cascade={cascade}>
        {kind === 'words' ? (
          <View
            className={cn(REPLY_BUBBLE, 'px-3.5 py-2', isLast && 'rounded-bl-[6px]')}
            style={{ borderCurve: 'continuous' }}>
            {/* New lines make room for themselves, so nothing under it jumps. */}
            {isWide ? <Reveal isGentle>{words}</Reveal> : words}
          </View>
        ) : (
          <View className="my-1">{words}</View>
        )}
      </Enter>
      {children}
    </View>
  );
});

/**
 * Comes in when its moment is there. Only how it is drawn changes, never its size or place, so this runs
 * without the app's code and nothing around it is laid out again.
 */
function Enter({ cascade, children }: { cascade: Cascade | null; children: ReactNode }) {
  const isMotionReduced = useReducedMotion();
  const [delay] = useState(() => cascade?.next(Date.now()) ?? null);

  return (
    <Animated.View
      style={
        delay !== null &&
        !isMotionReduced && {
          animationName: { from: { opacity: 0, transform: [{ translateY: 10 }] } },
          animationDuration: '420ms',
          animationDelay: `${delay}ms`,
          animationFillMode: 'backwards',
          animationTimingFunction: EASE_OUT,
        }
      }>
      {children}
    </Animated.View>
  );
}
