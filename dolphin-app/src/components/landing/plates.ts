import { css, Halftone } from '@/components/landing/halftone';
import { drawBeam, drawCircle, drawLighthouse } from '@/components/landing/shapes';
import { drawSwell } from '@/components/landing/swell';
import { COVER, swimmerAt } from '@/components/landing/swimmer';
import type { Scene } from '@/components/landing/use-scene';
import { COLOURS, DAY, NIGHT, rideAt, shadesOf, smooth, type Theme } from '@/components/landing/water';

const DOT = 5;

/** What the small pictures of the page have in common. */
abstract class Plate implements Scene {
  protected width = 0;
  protected height = 0;
  protected theme: Theme = 'light';
  protected shades: string[] = [];
  protected readonly halftone = new Halftone();

  constructor(
    protected readonly context: CanvasRenderingContext2D,
    protected readonly frame: HTMLElement,
  ) {}

  setTheme(theme: Theme): void {
    this.theme = theme;
    this.shades = shadesOf(COLOURS[theme].sea);
  }

  resize(width: number, height: number, sharpness: number): void {
    Object.assign(this, { width, height });
    this.halftone.resize(width, height, DOT, sharpness);
  }

  protected get colours() {
    return this.theme === 'dark' ? NIGHT : DAY;
  }

  protected get water() {
    return { width: this.width, shades: this.shades, glint: COLOURS[this.theme].glint };
  }

  /** Shows what was drawn with the pen, as dots. */
  protected print(): void {
    const { canvas } = this.halftone;
    this.halftone.print();
    this.context.drawImage(canvas, 0, 0, this.width, (canvas.height / canvas.width) * this.width);
  }

  abstract draw(time: number): void;
}

/** Small boats, each with a cargo from the page (`data-cargo`) in place of its sail. */
export class Fleet extends Plate {
  draw(time: number): void {
    const { context, width, height, halftone, colours, water } = this;
    const { pen } = halftone;
    const horizon = height * 0.5;
    const cargo = this.frame.querySelectorAll<HTMLElement>('[data-cargo]');
    const size = Math.min(1, width / (cargo.length * 88));
    context.clearRect(0, 0, width, height);
    drawSwell(context, { ...water, horizon, depth: height * 0.5 }, time, 0, 44);
    halftone.clear();
    cargo.forEach((element, index) => {
      const place = width * (0.1 + (0.8 * index) / (cargo.length - 1));
      const { heave, tilt, surge } = rideAt(place, time, index * 2.1);
      const x = place + surge * 0.35 * size;
      const y = horizon + (index % 2 ? 44 : 22) + heave * 5 * size;
      pen.save();
      pen.translate(x, y);
      pen.rotate(tilt);
      pen.scale(size, size);
      pen.fillStyle = css(colours.ink, 0.92);
      pen.beginPath();
      for (const [boatX, boatY] of [[-36, -13], [36, -13], [23, 11], [-23, 11]]) pen.lineTo(boatX, boatY);
      pen.fill();
      pen.restore();
      element.style.transform = `translate(${x}px, ${y - 15 * size}px) translate(-50%, -100%) rotate(${tilt}rad)`;
    });
    this.print();
    drawSwell(context, { ...water, horizon, depth: height * 0.5 }, time, 56);
  }
}

/** A photo and a page. Dolphin reads the page from top to bottom, and what it has read turns dark. */
export class Papers extends Plate {
  draw(time: number): void {
    const { context, width, height, halftone, colours } = this;
    const { pen } = halftone;
    const size = Math.min(1, width / 380);
    context.clearRect(0, 0, width, height);
    halftone.clear();
    const sheet = (x: number, tilt: number, content: () => void) => {
      pen.save();
      pen.translate(width / 2 + x * size, height / 2 + 6);
      pen.rotate(tilt);
      pen.scale(size, size);
      pen.globalCompositeOperation = 'destination-out';
      pen.fillStyle = '#000';
      pen.fillRect(-90, -114, 180, 228);
      pen.globalCompositeOperation = 'source-over';
      pen.fillStyle = css(colours.cloud, 0.2);
      pen.fillRect(-78, -102, 156, 204);
      content();
      pen.restore();
    };

    sheet(78, 0.2, () => {
      drawCircle(pen, 26, -44, 24, css(colours.disc, 0.8));
      pen.beginPath();
      pen.rect(-78, -102, 156, 204);
      pen.clip();
      for (const [x, radius, alpha] of [[-50, 96, 0.4], [44, 84, 0.7]]) {
        drawCircle(pen, x, 96, radius, css(colours.land, alpha));
      }
    });
    sheet(-58, -0.1, () => {
      const read = smooth(0.4, 3.6, time % 9) * 1.1;
      const lines = [0.5, 0, 0.92, 1, 0.84, 0.96, 0.4, 0, 0.88, 1, 0.62];
      lines.forEach((length, index) => {
        const at = index / lines.length;
        const isNow = read > at && read < at + 0.14 && read < 1.05;
        pen.fillStyle = isNow
          ? css(colours.lamp, 1)
          : read > at
            ? css(colours.ink, 0.86)
            : css(colours.cloud, 0.55);
        pen.fillRect(-60, -84 + index * 15.6, 120 * length, 7);
      });
    });
    this.print();
  }
}

/** Dolphin as a sign in the sky. Its stars are what it was told, and the page writes a few beside them. */
export class Memory extends Plate {
  draw(time: number): void {
    const { context, width, height, halftone, colours } = this;
    const { pen } = halftone;
    const { ground, under } = COLOURS[this.theme];
    const length = Math.min(300, width * 0.62);
    const [x, y] = [width / 2 + length * 0.04, height * 0.52 + Math.sin(time * 0.9) * 2];
    context.clearRect(0, 0, width, height);
    const show = swimmerAt(
      { x, y, length },
      { angle: -0.1, bend: -1.15, beat: 0.16, phase: time * 1.6, facing: 1 },
    );
    show(context, ground, COVER);
    context.globalAlpha = 0.34;
    show(context, under);
    context.globalAlpha = 1;

    halftone.clear();
    this.frame.querySelectorAll<HTMLElement>('[data-star]').forEach((element, index) => {
      const [starX, starY] = element.dataset.star!.split(' ').map(Number);
      const [atX, atY] = [x + starX * length, y + starY * length];
      const shine = smooth(0.2 + index * 0.45, 0.9 + index * 0.45, time);
      drawCircle(pen, atX, atY, 15, css(colours.lamp, 0.12 * shine));
      drawCircle(pen, atX, atY, 6.5, css(colours.lamp, shine));
      element.style.opacity = String(shine);
      element.style.left = `${atX}px`;
      element.style.top = `${atY}px`;
    });
    this.print();
  }
}

/** The beam turns, and lights up what it falls on (`data-lit`). */
export class Lighthouse extends Plate {
  draw(time: number): void {
    const { context, width, height, halftone, colours, water, theme } = this;
    const { pen } = halftone;
    const turn = Math.cos(time * 0.55 + 0.45);
    const size = Math.min(0.94, height / 262);
    const foot = height * 0.88;
    context.clearRect(0, 0, width, height);
    drawSwell(context, { ...water, horizon: foot - 6, depth: height * 0.24 }, time);
    halftone.clear();
    pen.save();
    pen.translate(width * 0.82, foot);
    pen.scale(size, size);
    drawBeam(pen, colours.lamp, turn, (width * 0.86) / size);
    drawLighthouse(pen, colours, theme === 'dark');
    pen.restore();
    this.print();
    const lit = this.frame.querySelector<HTMLElement>('[data-lit]');
    if (lit) lit.style.opacity = String(0.62 + 0.38 * smooth(0, 0.7, -turn));
  }
}
