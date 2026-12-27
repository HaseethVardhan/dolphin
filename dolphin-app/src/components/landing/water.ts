import { type Rgb } from '@/components/landing/halftone';

export const SHADES = 20;
/** How big something on the water is for each pixel that it is below the horizon. */
export const SCALE = 0.132;

export const COLOURS = {
  light: {
    ground: '#f8f7f4',
    dolphin: '#292925',
    under: '#2c5f8a',
    glint: '#c0923a',
    sea: ['#cfdbe2', '#a3c1d4', '#6a9abb', '#2c5f8a', '#1e3e5c'],
  },
  dark: {
    ground: '#171614',
    dolphin: '#eeece6',
    under: '#6e9ec2',
    glint: '#eeece6',
    sea: ['#1f3547', '#2c5272', '#4a7ca4', '#92b6ce', '#eeece6'],
  },
};
export type Theme = keyof typeof COLOURS;

export const DAY = {
  disc: [204, 146, 52] as Rgb,
  glow: [216, 168, 88] as Rgb,
  cloud: [120, 160, 188] as Rgb,
  land: [70, 104, 130] as Rgb,
  ink: [41, 41, 37] as Rgb,
  lamp: [204, 146, 52] as Rgb,
};
export const NIGHT = {
  disc: [238, 236, 230] as Rgb,
  glow: [150, 172, 190] as Rgb,
  cloud: [128, 152, 172] as Rgb,
  land: [62, 86, 106] as Rgb,
  ink: [226, 223, 214] as Rgb,
  lamp: [244, 200, 112] as Rgb,
};

/** The same number for the same input, between 0 and 1. */
export function hash(value: number): number {
  let mixed = Math.imul(value | 0, 374761393) + 668265263;
  mixed = Math.imul(mixed ^ (mixed >>> 13), 1274126177);
  return ((mixed ^ (mixed >>> 16)) >>> 0) / 4294967296;
}

export function smooth(from: number, to: number, value: number): number {
  const part = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return part * part * (3 - 2 * part);
}

export function shadesOf(stops: string[]): string[] {
  const parse = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  return Array.from({ length: SHADES }, (_, index) => {
    const along = (index / (SHADES - 1)) * (stops.length - 1);
    const first = Math.min(stops.length - 2, Math.floor(along));
    const [from, to] = [parse(stops[first]), parse(stops[first + 1])];
    return `rgb(${from.map((value, i) => Math.round(value + (to[i] - value) * (along - first))).join(' ')})`;
  });
}

/** How high the water is at a place, from about -1 to 1. `near` is 0 at the horizon. */
export function waveAt(x: number, near: number, time: number): number {
  return (
    0.5 * Math.sin(x * 0.0056 + near * 5.2 + time * 0.95) +
    0.32 * Math.sin(x * 0.0121 - near * 8.3 + time * 1.45 + 1.3) +
    0.2 * Math.sin(x * 0.0033 + near * 13 - time * 0.6 + 4)
  );
}

/** Half of a paper boat, for how far apart the water lifts its two ends. */
const HALF_BOAT = 46;

/**
 * How a boat moves at a place on the water: `heave` is up and down, from about -1 to 1, `tilt` is how it leans
 * into the slope under it, in radians, and `surge` is how far it has drifted, in pixels. `seed` tells boats apart.
 */
export function rideAt(x: number, time: number, seed = 0): { heave: number; tilt: number; surge: number } {
  const now = time * 0.85 + seed;
  const lift = (at: number) => waveAt(at, 0.5, now);
  return {
    heave: -lift(x),
    tilt: (lift(x - HALF_BOAT) - lift(x + HALF_BOAT)) * 0.36,
    surge: 11 * Math.sin(now * 0.31) + 6 * Math.sin(now * 0.53 + 1.3),
  };
}
