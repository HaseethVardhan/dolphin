import { Halftone, type Rgb } from '@/components/landing/halftone';
import { drawPaperBoat } from '@/components/landing/shapes';
import { waveAt } from '@/components/landing/water';

/** The picture that the boat is drawn in, and where it floats there. */
const BOX = { width: 300, height: 200, x: 150, y: 152 };
/** What a boat covers: a little more than its shape, so that nothing shows between its dots. */
const OUTLINE = [[-48, -22], [-24, -22], [0, -61], [24, -22], [48, -22], [31, 10], [-31, 10]];
/** How far the hull reaches at the water, to each side. */
const HULL = 37;

export interface FloatingBoat {
  x: number;
  /** Where the water is, when it is calm. */
  y: number;
  /** 1 is 92 pixels wide. */
  size: number;
  /** How far the water has let it down, in pixels, and how it leans. */
  heave: number;
  tilt: number;
}

interface BoatColours {
  ink: Rgb;
  ground: string;
  foam: string;
}

/** The front rows of the sea are drawn over a boat from here, below the horizon, so that it lies in the water. */
export const bowOf = (depth: number, size: number) => depth - 5 * size;

/** A paper boat that lies in the water, with small waves that break along its hull. */
export class Boat {
  private readonly halftone = new Halftone();

  resize(dot: number, sharpness: number): void {
    this.halftone.resize(BOX.width, BOX.height, dot, sharpness);
  }

  draw(context: CanvasRenderingContext2D, boat: FloatingBoat, { ink, ground, foam }: BoatColours, time: number): void {
    const { pen, canvas } = this.halftone;
    const { x, y, size, heave, tilt } = boat;
    const place = (on: CanvasRenderingContext2D) => {
      on.translate(BOX.x, BOX.y + heave);
      on.rotate(tilt);
      on.scale(size, size);
    };
    // The hull ends where the water begins, which goes up and down along it.
    const surfaceAt = (at: number) => BOX.y + (1 - 2.4 * waveAt((at * 3.4) / size, 0.5, time * 1.9)) * size;

    this.halftone.clear();
    pen.save();
    place(pen);
    drawPaperBoat(pen, ink);
    pen.restore();
    this.halftone.print();

    context.save();
    context.translate(x - BOX.x, y - BOX.y);
    context.save();
    context.beginPath();
    context.moveTo(0, 0);
    for (let at = 0; at <= BOX.width; at += 6) context.lineTo(at, surfaceAt(at - BOX.x));
    context.lineTo(BOX.width, 0);
    context.clip();
    context.save();
    place(context);
    context.fillStyle = ground;
    context.beginPath();
    for (const [outlineX, outlineY] of OUTLINE) context.lineTo(outlineX, outlineY);
    context.fill();
    context.restore();
    context.drawImage(canvas, 0, 0, BOX.width, (canvas.height / canvas.width) * BOX.width);
    context.restore();

    const reach = (HULL + 13) * size;
    const step = 5.5 * Math.max(0.8, Math.sqrt(size));
    context.fillStyle = foam;
    context.beginPath();
    for (let at = -reach; at <= reach; at += step) {
      const end = 1 - Math.max(0, Math.abs(at) / size - HULL + 6) / 20;
      const radius = (1 + 0.55 * Math.sin(at * 0.5 + time * 2.4)) * Math.sqrt(size) * 1.25 * end;
      if (radius <= 0.2) continue;
      const surface = surfaceAt(at);
      context.moveTo(BOX.x + at + radius, surface);
      context.arc(BOX.x + at, surface, radius, 0, 7);
    }
    context.fill();
    context.restore();
  }
}
