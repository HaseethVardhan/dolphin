import { useEffect, useState } from 'react';

import type { Bubble } from '@/lib/chat/bubbles';

/** A bubble this long is shown before it is whole, and the rest flows in. Nobody should wait for it. */
const LONG = 360;
/** Most replies are over by then, and take their place in one step. */
const GATHER_MS = 450;
/** What says that Dolphin is busy goes away first, so a bubble never takes a place that is in use. */
export const LEAVE_MS = 140;

interface Seated {
  /** How many bubbles have their place. */
  seated: number;
  /** How many of them were there from the start, and need no entrance. */
  settled: number;
  /** More take theirs in a moment. */
  isMakingRoom: boolean;
}

/**
 * Gives bubbles their places in as few steps as possible: all that are ready together. A quick reply is
 * one step, so the chat is laid out and scrolled only once for it.
 */
export function useSeated(bubbles: Bubble[], isWritten: boolean): Seated {
  const ready = bubbles.filter(({ isWhole, text }) => isWhole || text.length > LONG).length;
  const [settled] = useState(ready);
  const [count, setCount] = useState(ready);
  const [step, setStep] = useState<'wait' | 'leave' | 'sit'>('wait');
  const seated = Math.min(count, bubbles.length);
  const hasMore = ready > seated;

  useEffect(() => {
    if (!hasMore) return;
    const wait = isWritten ? 0 : GATHER_MS;
    const leave = setTimeout(() => setStep('leave'), wait);
    const sit = setTimeout(() => setStep('sit'), wait + LEAVE_MS);
    return () => {
      clearTimeout(leave);
      clearTimeout(sit);
    };
  }, [hasMore, isWritten]);

  // Everything that is ready by now, which may be more than when the wait began.
  if (step === 'sit') {
    setStep('wait');
    setCount(ready);
  }

  return { seated, settled, isMakingRoom: step === 'leave' && hasMore };
}
