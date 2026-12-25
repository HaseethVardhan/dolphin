import { useEffect, useRef } from 'react';
import { useReducedMotion } from 'react-native-reanimated';

import { COLUMNS, DOT_SIZES, drawDolphin, REST, ROWS } from '@/components/dolphin/body';
import type { DolphinProps } from '@/components/dolphin/dolphin';
import { createSwimmer, startTrick, swim } from '@/components/dolphin/swim';
import { usePreference } from '@/lib/preferences';

const STILL = drawDolphin(REST);
const FRAME_MS = 1000 / 30;
/** A longer gap means that the page was hidden, and Dolphin goes on from where it was. */
const LONGEST_STEP_MS = 50;

export function Dolphin({ width, mood, tricks }: DolphinProps) {
  const pathsRef = useRef<(SVGPathElement | null)[]>([]);
  const swimmerRef = useRef(createSwimmer());
  const moodRef = useRef(mood);
  const isMotionReduced = useReducedMotion();
  const isLively = usePreference('isDolphinLively');
  const isStill = isMotionReduced || !isLively;

  useEffect(() => {
    moodRef.current = mood;
  }, [mood]);

  useEffect(() => {
    if (tricks > 0) startTrick(swimmerRef.current);
  }, [tricks]);

  useEffect(() => {
    const show = (dots: string[]) =>
      dots.forEach((dots, index) => pathsRef.current[index]?.setAttribute('d', dots));
    if (isStill) return show(STILL);

    let last = performance.now();
    let request = requestAnimationFrame(function move(now) {
      request = requestAnimationFrame(move);
      // A little early is fine: waiting for the next frame would make the pace uneven.
      if (now - last < FRAME_MS - 4) return;
      const swimmer = swimmerRef.current;
      const seconds = Math.min(now - last, LONGEST_STEP_MS) / 1000;
      last = now;
      show(drawDolphin(swim(swimmer, seconds, moodRef.current), swimmer.drops));
    });
    return () => cancelAnimationFrame(request);
  }, [isStill]);

  return (
    <svg
      aria-hidden="true"
      className="text-foreground"
      fill="none"
      height={(width * ROWS) / COLUMNS}
      viewBox={`0 0 ${COLUMNS} ${ROWS}`}
      width={width}>
      {DOT_SIZES.map((size, index) => (
        <path
          key={size}
          ref={(path) => {
            pathsRef.current[index] = path;
          }}
          d={STILL[index]}
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth={size}
        />
      ))}
    </svg>
  );
}
