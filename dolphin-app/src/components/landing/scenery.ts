import { css, Halftone } from '@/components/landing/halftone';
import { drawBeam, drawCircle, drawLighthouse } from '@/components/landing/shapes';
import { DAY, NIGHT, smooth } from '@/components/landing/water';

const DOT = 6;
const SMALL_DOT = 5;

/** Fixed places, so that every visit has the same sky. */
const STARS = [
  [0.645, 0.24], [0.66, 0.62], [0.685, 0.4], [0.72, 0.2], [0.75, 0.32], [0.835, 0.19], [0.87, 0.31],
  [0.9, 0.5], [0.925, 0.24], [0.955, 0.42], [0.975, 0.19], [0.985, 0.55],
];
/** The edges of something that floats in the sea, in the picture. */
export interface Float {
  left: number;
  right: number;
  top: number;
}
const GULLS = [[0, 0.668, 0.25], [1, 0.698, 0.31], [2, 0.875, 0.53]];
const CLOUD = [[-0.36, 0.02, 0.1], [-0.2, -0.05, 0.15], [0.02, -0.1, 0.2], [0.22, -0.03, 0.14], [0.38, 0.03, 0.08]];

/**
 * What stands behind the sea: the sun or the moon, clouds and a lighthouse. They are drawn
 * small, and each point becomes a dot, on the same kind of grid that Dolphin is made of.
 */
export class Scenery {
  private readonly halftone = new Halftone();
  private readonly pen = this.halftone.pen;
  private width = 0;
  private horizon = 0;
  private ceiling = 0;
  private dot = DOT;
  private isNight = false;
  /** What else is in the picture, such as the phone. The sun or the moon looks out from behind it. */
  float: Float | null = null;

  /** The finished picture, as large as the sky. */
  get canvas(): HTMLCanvasElement {
    return this.halftone.canvas;
  }

  setNight(isNight: boolean): void {
    this.isNight = isNight;
  }

  resize(width: number, horizon: number, ceiling: number, sharpness: number): void {
    this.dot = this.isWide(width) ? DOT : SMALL_DOT;
    Object.assign(this, { width, horizon, ceiling });
    this.halftone.resize(width, horizon, this.dot, sharpness);
  }

  /** Where the light on the water comes from. */
  get lightX(): number {
    if (this.float) return this.float.right + 6;
    return this.width * (this.isWide(this.width) ? 0.8 : 0.62);
  }

  private isWide(width: number): boolean {
    return width >= 1024;
  }

  /** The height between the words and the sea, where a narrow screen shows its sky. */
  get gap(): number {
    return this.horizon - this.ceiling;
  }

  draw(time: number): void {
    if (this.halftone.isEmpty) return;
    this.halftone.clear();
    const isWide = this.isWide(this.width);

    if (this.isNight && isWide) this.drawStars(time);
    // Beside something that floats, the light is enough.
    if (this.float) this.drawLight(isWide);
    else this.drawAll(time, isWide);
    this.halftone.print();
  }

  private drawAll(time: number, isWide: boolean): void {
    // The moon is in front of the beam, or it would take on its colour.
    if (this.isNight) this.drawBeam(time, isWide);
    this.drawLight(isWide);
    this.drawClouds(time, isWide);
    this.drawLighthouse(isWide);
    if (!this.isNight && isWide) this.drawGulls(time);
  }

  private get colours() {
    return this.isNight ? NIGHT : DAY;
  }

  private drawStars(time: number): void {
    const { pen, width, horizon, dot } = this;
    STARS.forEach(([x, y], index) => {
      const shine = 0.1 + 0.16 * (1 + Math.sin(time * 1.3 + index * 2.4));
      pen.fillStyle = css(NIGHT.disc, shine);
      // Exactly on one dot.
      pen.fillRect(Math.round((x * width) / dot) * dot, Math.round((y * horizon) / dot) * dot, dot, dot);
    });
  }

  private drawLight(isWide: boolean): void {
    const { pen, horizon, lightX: x } = this;
    const { disc, glow } = this.colours;
    // Small and high, as it is in a real sky, and clear of the beam of the lighthouse.
    const radius = isWide ? this.float ? 54 : Math.min(44, horizon * 0.075) : this.float ? 34 : Math.min(26, this.gap * 0.24);
    const y = this.float ? this.float.top + radius : isWide ? horizon * 0.4 : horizon - this.gap * 0.6;

    const halo = pen.createRadialGradient(x, y, radius, x, y, radius * 2.4);
    halo.addColorStop(0, css(glow, 0.13));
    halo.addColorStop(0.5, css(glow, 0.035));
    halo.addColorStop(1, css(glow, 0));
    pen.fillStyle = halo;
    pen.fillRect(x - radius * 4, y - radius * 4, radius * 8, radius * 8);

    const face = pen.createRadialGradient(x - radius * 0.3, y - radius * 0.35, radius * 0.1, x, y, radius);
    face.addColorStop(0, css(disc, 1));
    face.addColorStop(0.65, css(disc, 0.82));
    face.addColorStop(1, css(disc, this.isNight ? 0.8 : 0.46));
    pen.globalCompositeOperation = 'destination-out';
    drawCircle(pen, x, y, radius, '#000');
    pen.globalCompositeOperation = 'source-over';
    drawCircle(pen, x, y, radius, face);

    if (this.isNight) {
      // A crescent, with a trace of the side in the dark.
      pen.save();
      pen.beginPath();
      pen.arc(x, y, radius, 0, 7);
      pen.clip();
      pen.globalCompositeOperation = 'destination-out';
      drawCircle(pen, x - radius * 0.42, y - radius * 0.2, radius * 0.96, 'rgb(0 0 0 / 0.93)');
      pen.restore();
    }
  }

  private drawClouds(time: number, isWide: boolean): void {
    const { width, horizon } = this;
    if (!isWide) return;
    const sway = (index: number) => Math.sin(time * 0.05 + index * 2) * width * 0.02;
    this.drawCloud(width * 0.7 + sway(0), horizon * 0.56, width * 0.115, 0.24);
    this.drawCloud(width * 0.92 + sway(1), horizon * 0.3, width * 0.14, 0.2);
  }

  private drawCloud(x: number, y: number, size: number, alpha: number): void {
    const { pen } = this;
    pen.save();
    // Flat below, as clouds over water are.
    pen.beginPath();
    pen.rect(x - size, y - size, size * 2, size * 1.04);
    pen.clip();
    pen.fillStyle = css(this.colours.cloud, alpha);
    pen.beginPath();
    for (const [dx, dy, radius] of CLOUD) {
      pen.moveTo(x + (dx + radius) * size, y + dy * size);
      pen.ellipse(x + dx * size, y + dy * size, radius * size, radius * size * 0.62, 0, 0, 7);
    }
    pen.fill();
    pen.restore();
  }

  /** Everything about the lighthouse is measured from its foot. */
  private standAtLighthouse(isWide: boolean): void {
    const { pen, width, horizon } = this;
    const size = isWide ? Math.min(1, horizon / 560) : Math.min(0.56, (this.gap - 6) / 236);
    pen.translate(width * (isWide ? 0.935 : 0.88), horizon + 6);
    pen.scale(size, size);
  }

  /** The beam turns, so it is long to the sides and short when it points at us. */
  private drawBeam(time: number, isWide: boolean): void {
    const { pen } = this;
    pen.save();
    this.standAtLighthouse(isWide);
    drawBeam(pen, NIGHT.lamp, Math.cos(time * 0.55), isWide ? 400 : 300);
    pen.restore();
  }

  private drawLighthouse(isWide: boolean): void {
    const { pen } = this;
    pen.save();
    this.standAtLighthouse(isWide);
    drawLighthouse(pen, this.colours, this.isNight);
    pen.restore();
  }

  private drawGulls(time: number): void {
    const { pen, width, horizon } = this;
    pen.strokeStyle = css(DAY.ink, 0.8);
    pen.lineWidth = 5;
    pen.lineCap = 'round';
    for (const [index, x, y] of GULLS) {
      const flap = Math.sin(time * 4.2 + index * 1.9) * 8;
      pen.save();
      pen.translate((x + Math.sin(time * 0.11 + index) * 0.018) * width, y * horizon + Math.sin(time * 0.7 + index) * 6);
      pen.beginPath();
      pen.moveTo(-23, -flap);
      pen.quadraticCurveTo(-10, -9, 0, 2);
      pen.quadraticCurveTo(10, -9, 23, -flap);
      pen.stroke();
      pen.restore();
    }
  }

  /** How much of the light's own colour the water shows at a place. */
  lightOn(x: number, depth: number): number {
    return 1 - smooth(0.5, 1, Math.abs(x - this.lightX) / (34 + depth * 0.6));
  }
}
