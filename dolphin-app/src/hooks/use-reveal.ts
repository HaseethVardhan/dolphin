import { createContext, useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'react-native-reanimated';

import { nextShown } from '@/lib/chat/reveal';

/** How often more words are shown. Each time is work, and the words fade in between. */
const STEP_MS = 48;
/** When the model is silent for this long, its last word is a whole one. */
const SILENCE_MS = 300;
/** How long a word takes to fade in. */
export const WORD_FADE_MS = 260;

export interface Reveal {
  /** How many characters of the text to show. */
  shown: number;
  /** Words are still coming in, or fading in. */
  isRevealing: boolean;
  /** Moves on while words fade in. */
  now: number;
}

/** Tells the words of a reply how far they have faded in. Only the apps need it. */
export const RevealClock = createContext(0);

/**
 * Lets text in at a steady pace while it is written, whatever the pace it arrives at. What was there
 * at the start is shown at once, and so is everything when motion is turned off.
 */
export function useReveal(text: string, isWritten: boolean): Reveal {
  const isMotionReduced = useReducedMotion();
  const [{ shown, now, isSettled }, setProgress] = useState(() => ({
    shown: text.length,
    now: 0,
    isSettled: true,
  }));
  const latest = useRef({ text, isWritten });
  const heardAt = useRef(0);
  useEffect(() => {
    latest.current = { text, isWritten };
  });
  useEffect(() => {
    heardAt.current = performance.now();
  }, [text]);

  const isBehind = shown < text.length;
  const isRevealing = !isMotionReduced && (isBehind || !isSettled);

  useEffect(() => {
    if (!isRevealing) return;
    let last = performance.now();
    let addedAt = last;
    let frame = requestAnimationFrame(function step(time) {
      frame = requestAnimationFrame(step);
      if (time - last < STEP_MS) return;
      const elapsed = time - last;
      last = time;
      setProgress((progress) => {
        const { text, isWritten } = latest.current;
        const isWhole = isWritten || time - heardAt.current > SILENCE_MS;
        const next = nextShown(text, progress.shown, elapsed, isWhole);
        if (next !== progress.shown) addedAt = time;
        const isDone = time - addedAt > WORD_FADE_MS;
        // While it waits for the model there is nothing to draw.
        if (isDone && progress.isSettled && next === progress.shown) return progress;
        return { shown: next, now: Date.now(), isSettled: isDone };
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [isRevealing]);

  return isMotionReduced
    ? { shown: text.length, isRevealing: false, now }
    : { shown: Math.min(shown, text.length), isRevealing, now };
}
