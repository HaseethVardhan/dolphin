import { useEffect, useMemo, useRef } from 'react';
import { useReducedMotion } from 'react-native-reanimated';

import { DOT_SIZES, drawDolphin, gridOf, heightOf, REST } from '@/components/dolphin/body';
import type { DolphinProps } from '@/components/dolphin/dolphin';
import { createSwimmer, startTrick, swim } from '@/components/dolphin/swim';
import { usePreference } from '@/lib/preferences';

const FRAME_MS = 1000 / 30;
/** A longer gap means that the page was hidden, and Dolphin goes on from where it was. */
const LONGEST_STEP_MS = 50;

export function Dolphin({ width, dot, mood, tricks }: DolphinProps) {
  const { columns, rows } = gridOf(dot);
  const still = useMemo(() => drawDolphin(REST, [], dot), [dot]);
  const svgRef = useRef<SVGSVGElement>(null);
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
    if (isStill) return show(still);

    let last = 0;
    let request = 0;
    function move(now: number) {
      request = requestAnimationFrame(move);
      // A little early is fine: waiting for the next frame would make the pace uneven.
      if (now - last < FRAME_MS - 4) return;
      const swimmer = swimmerRef.current;
      const seconds = Math.min(now - last, LONGEST_STEP_MS) / 1000;
      last = now;
      show(drawDolphin(swim(swimmer, seconds, moodRef.current), swimmer.drops, dot));
    }
    // Not while nobody can see it, such as behind another screen.
    const sight = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(request);
      if (!entry.isIntersecting) return;
      last = performance.now();
      request = requestAnimationFrame(move);
    });
    if (svgRef.current) sight.observe(svgRef.current);
    return () => {
      sight.disconnect();
      cancelAnimationFrame(request);
    };
  }, [dot, isStill, still]);

  return (
    <svg
      ref={svgRef}
      aria-hidden="true"
      className="text-foreground"
      fill="none"
      height={heightOf(width, dot)}
      viewBox={`0 0 ${columns} ${rows}`}
      width={width}>
      {DOT_SIZES.map((size, index) => (
        <path
          key={size}
          ref={(path) => {
            pathsRef.current[index] = path;
          }}
          d={still[index]}
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth={size}
        />
      ))}
    </svg>
  );
}
