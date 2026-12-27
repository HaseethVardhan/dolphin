import { hash, SCALE, SHADES, smooth, waveAt } from '@/components/landing/water';

interface Swell {
  width: number;
  horizon: number;
  /** How far the water reaches below the horizon. It fades out before that. */
  depth: number;
  shades: string[];
  glint: string;
  /** What shines on the water: where, how wide, and how much of it is up, from 0 to 1. */
  light?: { x: number; radius: number; strength: number };
  /** What floats on it and sends out rings: where, how far below the horizon, and how large. */
  boat?: { x: number; depth: number; size: number };
}

/** Rings that leave a boat all the time, because it is never still. */
function ringAt(x: number, row: number, boat: NonNullable<Swell['boat']>, time: number): number {
  const distance = Math.hypot(x - boat.x, (row - boat.depth) * 3.4) / boat.size;
  if (distance > 240) return 0;
  return 0.95 * Math.exp(-distance / 80) * Math.cos(distance * 0.085 - time * 2.6);
}

/** The far part of the sea in the hero, where words are only dots. Rows from `from` to `to`, by how far they are below the horizon. */
export function drawSwell(
  context: CanvasRenderingContext2D,
  { width, horizon, depth, shades, glint, light, boat }: Swell,
  time: number,
  from = 0,
  to = Infinity,
): void {
  for (let row = 3; row < depth; row += Math.max(4.6, row * SCALE * 0.9)) {
    if (row < from || row >= to) continue;
    const size = row * SCALE;
    const near = row / (depth * 0.6);
    const drift = time * 9 * near;
    const step = Math.max(7, size * 1.1);
    const dots = new Map<string, Path2D>();
    for (let index = Math.floor(drift / step); index * step - drift < width + step; index++) {
      const x = index * step - drift;
      const rise = waveAt((x + drift) / Math.max(near, 0.2), near, time) + (boat ? ringAt(x, row, boat, time) : 0);
      const grain = hash(index * 13 + Math.round(row));
      const shine = light
        ? light.strength * (1 - smooth(0.4, 1, Math.abs(x - light.x) / (light.radius * 0.8 + row * 0.7)))
        : 0;
      const isLit = rise > -0.1 && grain > 1 - 0.75 * shine;
      const shade = 0.34 + 0.36 * rise + (grain - 0.5) * 0.14;
      const colour = isLit ? glint : shades[Math.round(Math.max(0, Math.min(1, shade)) * (SHADES - 1))];
      let shape = dots.get(colour);
      if (!shape) dots.set(colour, (shape = new Path2D()));
      const radius = Math.max(0.7, size * (0.2 + 0.07 * rise));
      const y = horizon + row - rise * size * 0.6;
      shape.moveTo(x + radius, y);
      shape.arc(x, y, radius, 0, 7);
    }
    context.globalAlpha = smooth(-4, 26, row) * (1 - smooth(0.5, 1, row / depth));
    for (const [colour, shape] of dots) {
      context.fillStyle = colour;
      context.fill(shape);
    }
  }
  context.globalAlpha = 1;
}
