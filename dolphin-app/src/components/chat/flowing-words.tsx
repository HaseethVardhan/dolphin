import { useEffect, useRef, useState } from 'react';
import { Text as NativeText } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import type { FlowWord } from '@/lib/dictation/flow';

/** Each step is work, and the eye sees no more of a fade that is this short. */
const STEP_MS = 32;
const FADE_MS = 300;
const INK_MS = 320;
/** Of a word that may still change. */
const PALE = 0.7;
/** One that changes was there before, so it does not go away first. */
const CHANGES_FROM = 0.45;

export interface FlowingWordsProps {
  words: FlowWord[];
}

interface Times {
  bornAt: number;
  finishedAt: number | null;
}

/**
 * The words that were spoken last, each on its way in. Words inside a text cannot be moved by themselves in the apps, so here
 * they only fade, in small steps.
 */
export function FlowingWords({ words }: FlowingWordsProps) {
  const isMotionReduced = useReducedMotion();
  const times = useRef(new Map<number, Times>());
  const [opacities, setOpacities] = useState<ReadonlyMap<number, number>>(new Map());

  useEffect(() => {
    if (isMotionReduced) return;
    const begin = Date.now();
    times.current = new Map(
      words.map(({ key, waitMs, isFinished }) => {
        const known = times.current.get(key);
        const finishedAt = isFinished ? (known?.finishedAt ?? begin) : null;
        return [key, { bornAt: known?.bornAt ?? begin + waitMs, finishedAt }];
      }),
    );
    const restsAt = Math.max(
      ...[...times.current.values()].map(({ bornAt, finishedAt }) =>
        Math.max(bornAt + FADE_MS, (finishedAt ?? 0) + INK_MS),
      ),
    );
    let last = 0;
    let frame = requestAnimationFrame(function step(time) {
      const now = Date.now();
      if (now < restsAt) frame = requestAnimationFrame(step);
      else last = 0;
      if (time - last < STEP_MS - 4) return;
      last = time;
      setOpacities(new Map(words.map((word) => [word.key, opacityOf(word, times.current.get(word.key), now)])));
    });
    return () => cancelAnimationFrame(frame);
  }, [isMotionReduced, words]);

  return words.map((word) => (
    <NativeText key={word.key} style={{ opacity: isMotionReduced ? (word.isFinished ? 1 : PALE) : (opacities.get(word.key) ?? opacityOf(word)) }}>
      {word.space + word.text}
    </NativeText>
  ));
}

/** Without its times it has only just come. */
function opacityOf({ enters }: FlowWord, times?: Times, now = 0): number {
  const from = enters === 'change' ? CHANGES_FROM : 0;
  if (!times) return from * PALE;
  const shown = from + (1 - from) * eased((now - times.bornAt) / FADE_MS);
  const ink = times.finishedAt === null ? 0 : eased((now - times.finishedAt) / INK_MS);
  return shown * (PALE + (1 - PALE) * ink);
}

/** Fast at first, and soft at its end. */
function eased(share: number): number {
  return 1 - (1 - Math.min(1, Math.max(0, share))) ** 3;
}
