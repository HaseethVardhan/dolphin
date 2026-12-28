import { useEffect, useId, useRef } from 'react';

import type { VoiceWaveProps } from '@/components/chat/voice-wave';
import { drawWave, STEP_MS, STROKE, WAVE_HEIGHT, withLevel } from '@/lib/dictation/wave';

/** How long the wave takes to fill the line when it begins. */
const FILL_MS = 520;
/** A longer gap means that the page was hidden, and the wave goes on from where it was. */
const LONGEST_STEP_MS = 50;

export function VoiceWave({ width, getLevel, isRunning }: VoiceWaveProps) {
  const pathRef = useRef<SVGPathElement>(null);
  const fadeId = `wave-${useId().replace(/\W/g, '')}`;
  const widthRef = useRef(width);

  useEffect(() => {
    widthRef.current = width;
  }, [width]);

  useEffect(() => {
    if (!isRunning) return;
    let levels: number[] = [];
    let step = 0;
    let count = 0;
    let loudest = 0;
    let gone = 0;
    let last = performance.now();
    let request = requestAnimationFrame(function move(now) {
      request = requestAnimationFrame(move);
      const passed = Math.min(LONGEST_STEP_MS, Math.max(0, now - last));
      last = now;
      gone += passed;
      step += passed / STEP_MS;
      loudest = Math.max(loudest, getLevel());
      if (step >= 1) {
        step -= 1;
        levels = withLevel(levels, loudest, (count += 1), widthRef.current);
        loudest = 0;
      }
      const left = 1 - Math.min(1, gone / FILL_MS);
      pathRef.current?.setAttribute('d', drawWave(levels, widthRef.current, step, gone / 1_000, 1 - left ** 3));
    });
    return () => cancelAnimationFrame(request);
  }, [getLevel, isRunning]);

  return (
    <svg aria-hidden="true" className="block text-foreground" width={width} height={WAVE_HEIGHT} fill="none">
      <linearGradient id={fadeId} gradientUnits="userSpaceOnUse" x1={0} x2={width}>
        <stop offset="0" stopColor="currentColor" stopOpacity={0} />
        <stop offset="0.45" stopColor="currentColor" stopOpacity={0.55} />
        <stop offset="1" stopColor="currentColor" />
      </linearGradient>
      <path ref={pathRef} stroke={`url(#${fadeId})`} strokeLinecap="round" strokeWidth={STROKE} />
    </svg>
  );
}
