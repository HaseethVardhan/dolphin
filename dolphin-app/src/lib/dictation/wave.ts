/** Between two strokes, and how long one takes to go that far. */
export const GAP = 6;
export const STEP_MS = 85;
export const WAVE_HEIGHT = 24;
export const STROKE = 2.5;
/** A little less than half of the height, for the round ends. */
const REACH = (WAVE_HEIGHT - STROKE) / 2;
/** Where nobody speaks there are dots, and they rise and fall a little: it listens. */
const RIPPLE = 0.07;
/** A voice into a microphone is mostly loud, and without this its strokes would all be equally high. */
const CONTRAST = 1.8;
/** How much lower than the voice a stroke is at most. */
const ROUGHNESS = 0.4;
/** How many strokes at the front of the wave are still growing. */
const FRONT = 4;

/** How many strokes there are in a wave, with the one that comes in and the one that goes. */
export function strokesIn(width: number): number {
  'worklet';
  return Math.ceil(width / GAP) + 2;
}

/**
 * A voice on its way from the right to the left, as the path of its strokes. `levels` is how loud it was, newest first, and
 * `step` how far the newest has come in, from 0 to 1. `reach` is how much of the way the wave has filled since it began.
 */
export function drawWave(levels: number[], width: number, step: number, seconds: number, reach: number): string {
  'worklet';
  const count = strokesIn(width);
  let path = '';
  for (let index = 0; index < count; index += 1) {
    const x = width - (index + step) * GAP + GAP / 2;
    if (x < STROKE / 2 || x > width - STROKE / 2) continue;
    const isThere = Math.min(1, Math.max(0, (reach * (count + FRONT + 1) - index - step) / FRONT));
    if (isThere === 0) break;
    // Each comes in as a dot and grows to its size on the first steps.
    const grown = Math.min(1, (index + step) / 1.5);
    const ripple = RIPPLE * (1 + Math.sin((index + step) * 0.55 + seconds * 2.4));
    const half = Math.max(0.01, Math.min(1, ripple + (levels[index] ?? 0) ** CONTRAST * grown) * REACH * isThere);
    path += `M${x.toFixed(1)} ${(WAVE_HEIGHT / 2 - half).toFixed(2)}v${(half * 2).toFixed(2)}`;
  }
  return path;
}

/** From now on `level` is the newest, and the `count`th of all. As many are kept as can be seen. */
export function withLevel(levels: number[], level: number, count: number, width: number): number[] {
  'worklet';
  // No two are quite the same, or a loud voice would be a block.
  const own = 1 - ROUGHNESS * Math.abs(Math.sin(count * 2.3));
  return [level * own, ...levels].slice(0, strokesIn(width));
}
