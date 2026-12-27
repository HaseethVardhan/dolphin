import { COVER, swimmerAt } from '@/components/landing/swimmer';
import type { Scene } from '@/components/landing/use-scene';
import { COLOURS, hash, SHADES, shadesOf, smooth, type Theme } from '@/components/landing/water';

/** What Dolphin speaks, each in its own script. */
const LANGUAGES = [
  'हिन्दी', 'தமிழ்', 'বাংলা', 'English', 'తెలుగు', 'मराठी', 'ગુજરાતી', 'ಕನ್ನಡ', 'Hinglish', 'മലയാളം', 'ਪੰਜਾਬੀ', 'ଓଡ଼ିଆ',
];
const FONT = '"Instrument Sans", "Noto Sans", system-ui, sans-serif';
/** Words are measured once at this size. */
const MEASURE = 100;
/** How long a sound takes from one arch to the next. */
const ARCH_MS = 75;
/** Beyond this angle a word would stand on its side. */
const OPEN = 1.36;

interface Arch {
  radius: number;
  size: number;
  /** Which word comes first. */
  first: number;
}

/** The voice of Dolphin: arches of language names that spread from it, as sound does under water. */
export class Dome implements Scene {
  /** How loud the voice was so many milliseconds ago, from 0 to 1. */
  levelAt: (ago: number) => number = () => 0;
  private width = 0;
  private height = 0;
  private theme: Theme = 'light';
  private shades: string[] = [];
  private arches: Arch[] = [];
  private widths: number[] = [];

  constructor(private readonly context: CanvasRenderingContext2D) {}

  setTheme(theme: Theme): void {
    this.theme = theme;
    this.shades = shadesOf(COLOURS[theme].sea);
  }

  resize(width: number, height: number): void {
    Object.assign(this, { width, height });
    const { context } = this;
    context.font = `500 ${MEASURE}px ${FONT}`;
    this.widths = LANGUAGES.map((name) => context.measureText(name).width / MEASURE);
    this.arches = [];
    const start = this.length * 0.66;
    let size = width >= 560 ? 15 : 12;
    for (let radius = start; radius < height - this.length * 0.3 - size; radius += size * 2.15) {
      this.arches.push({ radius, size, first: (this.arches.length * 5) % LANGUAGES.length });
      size *= 1.115;
    }
  }

  private get length(): number {
    return Math.min(216, this.width * 0.42);
  }

  draw(time: number): void {
    const { context, width, height } = this;
    const { ground, dolphin } = COLOURS[this.theme];
    context.clearRect(0, 0, width, height);
    const x = width / 2;
    const y = height - this.length * 0.3;
    this.arches.forEach((arch, index) => this.drawArch(arch, index, x, y, time));

    const show = swimmerAt(
      { x: x + this.length * 0.05, y: y - this.length * 0.05 + Math.sin(time * 1.2) * 3, length: this.length },
      { angle: -0.16, bend: -0.9, beat: 0.2, phase: time * 2.4, facing: -1 },
    );
    show(context, ground, COVER);
    show(context, dolphin);
  }

  private drawArch({ radius, size, first }: Arch, index: number, x: number, y: number, time: number): void {
    const { context, shades, theme, widths } = this;
    const level = this.levelAt(index * ARCH_MS);
    const gap = 1.15;
    const lap = widths.reduce((sum, width) => sum + width + gap, 0) * (size / radius);
    const turn = time * 0.012 * (index % 2 ? 1 : -1) + hash(index * 17) * 6;
    const reach = radius + level * size * 0.5;
    // The outer arches are far away, and end softly.
    const presence = 1 - 0.55 * smooth(0.55, 1, index / this.arches.length);

    context.textAlign = 'center';
    context.font = `500 ${size}px ${FONT}`;
    let at = -OPEN - ((((turn % lap) + lap) % lap));
    for (let word = 0; at < OPEN; word++) {
      const which = (first + word) % LANGUAGES.length;
      const wide = widths[which] * (size / radius);
      const middle = at + wide / 2;
      at += wide + gap * (size / radius);
      const side = Math.abs(middle);
      if (side > OPEN) continue;
      const wave = 0.5 + 0.5 * Math.sin(time * 1.5 - index * 0.75 + middle * 1.4);
      const isLit = level > 0.3 && hash(index * 31 + word) < level * 0.4;
      const shade = Math.min(1, 0.16 + 0.34 * wave + 0.6 * level);
      context.save();
      context.translate(x + Math.sin(middle) * reach, y - Math.cos(middle) * reach);
      context.rotate(middle);
      context.globalAlpha = presence * (1 - smooth(0.72, OPEN, side));
      context.fillStyle = isLit ? COLOURS[theme].glint : shades[Math.round(shade * (SHADES - 1))];
      context.fillText(LANGUAGES[which], 0, 0);
      context.restore();
    }
    context.globalAlpha = 1;
  }
}
