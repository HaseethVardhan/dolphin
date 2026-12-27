import { COVER, swimmerAt } from '@/components/landing/swimmer';
import type { Scene } from '@/components/landing/use-scene';
import { COLOURS, hash, smooth, type Theme } from '@/components/landing/water';

const LEAP = { from: 0.15, seconds: 1.35 };
const GRAVITY = 520;
/** In the middle of the leap. */
export const LEAP_STILL_AT = LEAP.from + LEAP.seconds / 2;

/** Dolphin leaps once over what is under the picture, with a splash where it comes out and goes in. */
export class Leap implements Scene {
  private width = 0;
  private height = 0;
  private theme: Theme = 'light';

  constructor(private readonly context: CanvasRenderingContext2D) {}

  setTheme(theme: Theme): void {
    this.theme = theme;
  }

  resize(width: number, height: number): void {
    Object.assign(this, { width, height });
  }

  draw(time: number): void {
    const { context, width, height } = this;
    const { ground, dolphin, under } = COLOURS[this.theme];
    context.clearRect(0, 0, width, height);
    const length = Math.min(200, width * 0.42);
    const top = height - length * 0.42;
    const [start, end] = [width * 0.22, width * 0.8];
    const part = (time - LEAP.from) / LEAP.seconds;
    if (part > -0.1 && part < 1.1) {
      const speed = 4 * top * (1 - 2 * part);
      const show = swimmerAt(
        { x: start + (end - start) * part, y: height + length * 0.2 - 4 * top * part * (1 - part), length },
        { angle: Math.atan2(-speed, end - start) * 0.92, bend: -1.6, beat: 0.2, phase: time * 8, facing: 1 },
      );
      show(context, ground, COVER);
      show(context, dolphin);
    }
    this.drawSplash(start, time - LEAP.from, under);
    this.drawSplash(end, time - LEAP.from - LEAP.seconds, under);
  }

  private drawSplash(x: number, age: number, colour: string): void {
    if (age < 0 || age > 0.9) return;
    const { context, height } = this;
    context.fillStyle = colour;
    for (let drop = 0; drop < 22; drop++) {
      const [side, push, size] = [0, 1, 2].map((n) => hash(drop * 7 + n + Math.round(x)));
      const up = (90 + 170 * push) * age - 0.5 * GRAVITY * age * age;
      if (up < 0) continue;
      context.globalAlpha = smooth(0, 14, up);
      context.beginPath();
      context.arc(x + (side - 0.5) * (34 + 190 * age), height - up, 1.2 + 2 * size, 0, 7);
      context.fill();
    }
    context.globalAlpha = 1;
  }
}
