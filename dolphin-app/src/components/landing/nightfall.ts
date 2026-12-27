import { Boat, bowOf } from '@/components/landing/boat';
import { css, Halftone } from '@/components/landing/halftone';
import { drawCircle } from '@/components/landing/shapes';
import { drawSwell } from '@/components/landing/swell';
import { COVER, swimmerAt } from '@/components/landing/swimmer';
import type { Scene } from '@/components/landing/use-scene';
import { COLOURS, DAY, NIGHT, rideAt, shadesOf, smooth, type Theme } from '@/components/landing/water';

type Light = 'day' | 'night';

/** In the light theme night is the dark theme. In the dark theme it is darker still. */
const DEEP_NIGHT = { ...COLOURS.dark, ground: '#0b141d', sea: ['#16293a', '#234460', '#3f7096', '#86aeca', '#eeece6'] };
const PALETTES = {
  light: { day: COLOURS.light, night: COLOURS.dark },
  // The sun is gold there too, and so is its light on the water.
  dark: { day: { ...COLOURS.dark, glint: '#d99a3c' }, night: DEEP_NIGHT },
};

/** When night comes and goes, as shares of the way through the scene. */
const DUSK = { from: 0.2, to: 0.44 };
const DAWN = { from: 0.7, to: 0.9 };
/** The part of the width where day and night are both there, as dots. */
const BAND = 0.62;
/** Dolphins that work at night: where they leap, as distances from the boat, and when. */
const HELPERS = [
  { x: -452, from: 0, length: 118, height: 74 },
  { x: 84, from: 0.36, length: 104, height: 88 },
  { x: -222, from: 0.7, length: 96, height: 62 },
];
/** They are small, and made of dots about as large as those of the boat. */
const HELPER_DOT = 1;
/** The sky is large and slow, so it is drawn less often than the sea. */
const SKY_EVERY = 1 / 24;
const LEAP_SECONDS = 2.7;
const STARS = [
  [0.44, 0.2], [0.5, 0.36], [0.56, 0.14], [0.8, 0.12], [0.86, 0.34], [0.9, 0.2], [0.95, 0.46], [0.47, 0.56],
];

/** Where they are and how large, as shares of the moon. */
const MOON_SEAS = [
  [-0.46, -0.28, 0.3], [-0.34, 0.02, 0.36], [-0.12, -0.42, 0.3], [0.14, -0.26, 0.24], [0.02, -0.02, 0.22],
  [0.56, -0.2, 0.16], [-0.3, 0.38, 0.2],
];

const mix = (from: number, to: number, part: number) => from + (to - from) * part;

/** How far the change has got at a place, from 0 to 1. Both come from the right. `x` and `y` are shares of the picture. */
function passedAt(x: number, y: number, part: number): number {
  const edge = mix(1.06, -BAND - 0.06, part);
  return Math.max(0, Math.min(1, (x + (y - 0.5) * 0.1 - edge) / BAND));
}

const partOf = ({ from, to }: typeof DUSK, progress: number) => (progress - from) / (to - from);

/** How clear of the dots a place is: 1 where it is all day or all night, and 0 where small words cannot be read. */
export function clearnessAt(x: number, y: number, progress: number): number {
  return [DUSK, DAWN].reduce((least, change) => {
    const passed = passedAt(x, y, partOf(change, progress));
    return Math.min(least, 1 - smooth(0.02, 0.2, Math.min(passed, 1 - passed)));
  }, 1);
}

/** A paper boat goes out by day, Dolphin works by night, and in the morning the boat is back. */
export class Nightfall implements Scene {
  /** How far the reader is through it, from 0 to 1. */
  progress = 0;
  private width = 0;
  private height = 0;
  private horizon = 0;
  private theme: Theme = 'light';
  private shades = { day: [] as string[], night: [] as string[] };
  private readonly skies = { day: new Halftone(), night: new Halftone() };
  private skyDrawnAt = { day: -1, night: -1 };
  private readonly boat = new Boat();
  private readonly layer = document.createElement('canvas');
  private readonly mask = document.createElement('canvas');

  constructor(
    private readonly context: CanvasRenderingContext2D,
    private readonly frame: HTMLElement,
  ) {}

  setTheme(theme: Theme): void {
    this.theme = theme;
    this.skyDrawnAt = { day: -1, night: -1 };
    const { day, night } = PALETTES[theme];
    this.shades = { day: shadesOf(day.sea), night: shadesOf(night.sea) };
  }

  resize(width: number, height: number, sharpness: number): void {
    Object.assign(this, { width, height, skyDrawnAt: { day: -1, night: -1 } });
    // The sea ends above the words (`data-under-sea`), however high they stand.
    const words = this.frame.querySelector<HTMLElement>('[data-under-sea]')?.offsetTop ?? height;
    this.horizon = Math.round(Math.min(height * (this.isWide ? 0.6 : 0.58), words - height * 0.17));
    this.skies.day.resize(width, this.horizon, this.dot, sharpness);
    this.skies.night.resize(width, this.horizon, this.dot, sharpness);
    this.boat.resize(this.isWide ? 4 : 3.5, sharpness);
    for (const canvas of [this.layer, this.mask]) {
      canvas.width = Math.round(width * sharpness);
      canvas.height = Math.round(height * sharpness);
      canvas.getContext('2d')!.setTransform(sharpness, 0, 0, sharpness, 0, 0);
    }
  }

  private get isWide(): boolean {
    return this.width >= 768;
  }

  private get dot(): number {
    return this.isWide ? 6 : 5;
  }

  private get discRadius(): number {
    return Math.min(this.height * 0.185, this.width * (this.isWide ? 0.16 : 0.24));
  }

  private get discX(): number {
    return this.width * (this.isWide ? 0.67 : 0.62);
  }

  draw(time: number): void {
    const { context, progress, width, height } = this;
    const dusk = partOf(DUSK, progress);
    const dawn = partOf(DAWN, progress);
    if (dusk <= 0 || dawn >= 1) return this.paint(context, 'day', time);
    this.paint(context, 'night', time);
    if (dusk >= 1 && dawn <= 0) return;

    this.paint(this.layer.getContext('2d')!, 'day', time);
    const mask = this.mask.getContext('2d')!;
    mask.globalCompositeOperation = 'source-over';
    mask.clearRect(0, 0, width, height);
    mask.fill(this.daylight(dusk < 1 ? dusk : dawn, dusk < 1));
    mask.globalCompositeOperation = 'source-in';
    mask.drawImage(this.layer, 0, 0, width, height);
    context.drawImage(this.mask, 0, 0, width, height);
  }

  /** Where it is day while night comes, or goes: dots that shrink towards the night. */
  private daylight(part: number, isDusk: boolean): Path2D {
    const { width, height } = this;
    const cell = this.isWide ? 14 : 11;
    const shape = new Path2D();
    for (let y = cell / 2; y < height + cell; y += cell) {
      for (let x = cell / 2; x < width + cell; x += cell) {
        const passed = passedAt(x / width, y / height, part);
        const day = isDusk ? 1 - passed : passed;
        if (day <= 0.02) continue;
        if (day >= 1) {
          shape.rect(x - cell / 2, y - cell / 2, cell, cell);
          continue;
        }
        // At this size the circles reach the corners of their cells.
        const radius = day * cell * 0.72;
        shape.moveTo(x + radius, y);
        shape.arc(x, y, radius, 0, 7);
      }
    }
    return shape;
  }

  private paint(context: CanvasRenderingContext2D, light: Light, time: number): void {
    const { width, height, horizon, progress } = this;
    const palette = PALETTES[this.theme][light];
    context.fillStyle = palette.ground;
    context.fillRect(0, 0, width, height);

    const up = this.discHeight(light);
    // When time stands still, each picture is a change that somebody asked for.
    const age = Math.abs(time - this.skyDrawnAt[light]);
    if (age === 0 || age >= SKY_EVERY) {
      this.paintSky(light, up, time);
      this.skyDrawnAt[light] = time;
    }
    const { canvas } = this.skies[light];
    context.drawImage(canvas, 0, 0, width, (canvas.height / canvas.width) * width);

    const boat = this.boatAt(time);
    const bow = bowOf(boat.depth, boat.size);
    const water = {
      width,
      horizon,
      depth: height * 0.2,
      shades: this.shades[light],
      glint: palette.glint,
      boat,
      light: { x: this.discX, radius: this.discRadius, strength: smooth(-1, 0.4, up) },
    };
    drawSwell(context, water, time, 0, bow);
    if (light === 'night') this.paintHelpers(context, boat, time, smooth(0.38, 0.5, progress) * (1 - smooth(0.68, 0.76, progress)));
    const { ink } = this.theme === 'light' && light === 'day' ? DAY : NIGHT;
    const foam = this.shades[light][light === 'day' && this.theme === 'light' ? 9 : 13];
    this.boat.draw(context, { ...boat, y: horizon + boat.depth }, { ink, ground: palette.ground, foam }, time);
    drawSwell(context, water, time, bow);
  }

  /** How far the middle of the sun or the moon is above the horizon, in radii. */
  private discHeight(light: Light): number {
    const { progress } = this;
    if (light === 'night') return mix(-1.1, 1.24, smooth(0.26, 0.6, progress));
    return progress < 0.5 ? mix(0.95, -1.1, smooth(0, 0.4, progress)) : mix(-1.1, 0.3, smooth(0.72, 1, progress));
  }

  private paintSky(light: Light, up: number, time: number): void {
    const { width, horizon, discX: x, discRadius: radius, dot } = this;
    const sky = this.skies[light];
    const { pen } = sky;
    const { disc, glow } = light === 'day' ? DAY : NIGHT;
    const y = horizon - up * radius;
    sky.clear();
    if (light === 'night') {
      STARS.forEach(([starX, starY], index) => {
        pen.fillStyle = css(NIGHT.disc, 0.16 + 0.14 * (1 + Math.sin(time * 1.1 + index * 2.4)));
        pen.fillRect(Math.round((starX * width) / dot) * dot, Math.round((starY * horizon) / dot) * dot, dot, dot);
      });
    }
    const halo = pen.createRadialGradient(x, y, radius, x, y, radius * 1.9);
    halo.addColorStop(0, css(glow, 0.12));
    halo.addColorStop(0.5, css(glow, 0.035));
    halo.addColorStop(1, css(glow, 0));
    pen.fillStyle = halo;
    pen.fillRect(x - radius * 2, y - radius * 2, radius * 4, radius * 4);
    const face = pen.createRadialGradient(x - radius * 0.3, y - radius * 0.4, radius * 0.1, x, y, radius);
    face.addColorStop(0, css(disc, 0.96));
    face.addColorStop(0.6, css(disc, 0.72));
    face.addColorStop(1, css(disc, 0.34));
    pen.globalCompositeOperation = 'destination-out';
    drawCircle(pen, x, y, radius, '#000');
    pen.globalCompositeOperation = 'source-over';
    drawCircle(pen, x, y, radius, face);
    if (light === 'night') {
      // The seas of the moon: they run into each other, and have no edge.
      pen.globalCompositeOperation = 'destination-out';
      for (const [seaX, seaY, size] of MOON_SEAS) {
        const [atX, atY] = [x + seaX * radius, y + seaY * radius];
        const sea = pen.createRadialGradient(atX, atY, 0, atX, atY, size * radius);
        sea.addColorStop(0.35, 'rgb(0 0 0 / 0.34)');
        sea.addColorStop(1, 'rgb(0 0 0 / 0)');
        drawCircle(pen, atX, atY, size * radius, sea);
      }
      pen.globalCompositeOperation = 'source-over';
    }
    sky.print();
  }

  /** It leaves from near the reader, is small under the moon, and comes back. */
  private boatAt(time: number) {
    const { width, isWide, progress } = this;
    const away = smooth(0.04, 0.52, progress);
    const back = smooth(0.66, 0.98, progress);
    const far = away - back;
    const depth = mix(isWide ? 84 : 54, 12, far);
    const size = mix(isWide ? 1.72 : 1.15, isWide ? 0.82 : 0.56, far);
    const x = width * (back > 0 ? mix(0.67, isWide ? 0.4 : 0.42, back) : mix(isWide ? 0.3 : 0.26, 0.67, away));
    // The same water for the whole way, so that the scroll does not shake it.
    const { heave, tilt, surge } = rideAt(0, time);
    return { x: x + surge * size, depth, heave: heave * 6 * size, tilt, size };
  }

  /** Where the three leaping helper dolphins peak (left to right), in stage pixels, for synced UI labels. */
  getHelperAnchors(): { x: number; y: number }[] {
    const { width, horizon, isWide, progress } = this;
    if (width <= 0 || horizon <= 0) return [];
    const away = smooth(0.04, 0.52, progress);
    const back = smooth(0.66, 0.98, progress);
    const boatX = width * (back > 0 ? mix(0.67, isWide ? 0.4 : 0.42, back) : mix(isWide ? 0.3 : 0.26, 0.67, away));
    const size = isWide ? 1 : 0.62;
    const surface = horizon + 18;
    const anchorBoatX = Math.min(boatX, width * 0.7);
    const padX = Math.min(92, width * 0.14);
    const ordered = [HELPERS[0], HELPERS[2], HELPERS[1]];
    return ordered.map(({ x, height }) => ({
      x: Math.max(padX, Math.min(width - padX, anchorBoatX + (x + 75) * size)),
      y: Math.max(120, surface + (12 - height) * size - 34),
    }));
  }

  /** A big task is done in parts, side by side. */
  private paintHelpers(
    context: CanvasRenderingContext2D,
    boat: ReturnType<Nightfall['boatAt']>,
    time: number,
    alpha: number,
  ): void {
    if (alpha <= 0) return;
    const { horizon, isWide, width } = this;
    const size = isWide ? 1 : 0.62;
    const surface = horizon + 18;
    const { ground, dolphin } = PALETTES[this.theme].night;
    for (const { x, from, length, height } of HELPERS) {
      const turn = (time / LEAP_SECONDS + from) % 1;
      if (turn > 0.62) continue;
      const part = turn / 0.62;
      const slope = (4 * height * (1 - 2 * part)) / 170;
      const show = swimmerAt(
        {
          x: Math.min(boat.x, width * 0.7) + (x + part * 150) * size,
          y: surface + (12 - 4 * height * part * (1 - part)) * size,
          length: length * size,
        },
        { angle: -Math.atan(slope) * 0.8, bend: -1.4, beat: 0.2, phase: time * 8, facing: 1 },
        HELPER_DOT,
      );
      context.save();
      context.globalAlpha = alpha;
      context.beginPath();
      context.rect(0, 0, width, surface);
      context.clip();
      show(context, ground, COVER);
      show(context, dolphin);
      context.restore();
    }
  }
}
