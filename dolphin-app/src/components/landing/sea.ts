import { DOT_SIZES, drawDolphin, type Pose } from '@/components/dolphin/body';
import { Scenery } from '@/components/landing/scenery';

/** Tasks that people hand over. The sea is made of them. */
const TASKS = [
  'Compare health insurance for my parents',
  'Jaipur ka 3 din ka plan banao',
  'Write to my landlord about the deposit',
  'किराये के करार को आसान शब्दों में समझाओ',
  'Turn my notes into a proposal',
  'Find free courses to learn Excel',
  'या अर्जाचं मराठीत भाषांतर कर',
  'Plan a week of dinners for four',
  'Interview ki taiyari karwao',
  'Read this policy and tell me the catch',
  'Which phone lasts longest under ₹20,000?',
  'दुकान के लिए ऑफ़र का मैसेज लिखो',
  'Make a study plan for my board exams',
  'Draft a reply to this complaint',
  'लग्नाच्या खर्चाची यादी बनव',
  'Research three suppliers in Surat',
  'Explain my payslip, line by line',
  'Bank ko shikayat likh do',
  'Summarise this report in ten lines',
  'Find a quiet hill station for May',
];
const FONT = '"Instrument Sans", "Kohinoor Devanagari", "Noto Sans Devanagari", system-ui, sans-serif';
/** How big a word is for each pixel that it is below the horizon. */
const SCALE = 0.132;
/** Words smaller than this are only dots. */
const LEAST_SIZE = 9;
/** From this size on, a wave bends a word instead of tilting it. */
const BENDS_FROM = 20;
/**
 * Words tilt in steps this large, in radians. A browser draws a letter anew for each angle it has not
 * seen, and with an angle for every letter the page fell to 20 frames a second.
 */
const TILT = 0.07;
const SHADES = 20;
const SPRAY = [...'aeknrst', 'क', 'म', 'र', 'ल', 'आ'];

const COLOURS = {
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
type Theme = keyof typeof COLOURS;

interface Piece {
  text: string;
  x: number;
  width: number;
}
interface Row {
  /** How far it is below the horizon. */
  depth: number;
  size: number;
  /** How near it is: 1 where Dolphin swims, and less towards the horizon. */
  near: number;
  start: number;
  pieces: Piece[];
  length: number;
}
export interface Pointer {
  x: number;
  y: number;
  /** From 0 to 1. */
  strength: number;
}

/** The same number for the same input, between 0 and 1. */
function hash(value: number): number {
  let mixed = Math.imul(value | 0, 374761393) + 668265263;
  mixed = Math.imul(mixed ^ (mixed >>> 13), 1274126177);
  return ((mixed ^ (mixed >>> 16)) >>> 0) / 4294967296;
}

function smooth(from: number, to: number, value: number): number {
  const part = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return part * part * (3 - 2 * part);
}

function shadesOf(stops: string[]): string[] {
  const parse = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  return Array.from({ length: SHADES }, (_, index) => {
    const along = (index / (SHADES - 1)) * (stops.length - 1);
    const first = Math.min(stops.length - 2, Math.floor(along));
    const [from, to] = [parse(stops[first]), parse(stops[first + 1])];
    return `rgb(${from.map((value, i) => Math.round(value + (to[i] - value) * (along - first))).join(' ')})`;
  });
}

/** Each leap: when it starts and ends, how high it is, and where, as shares of the height and width. */
const LEAPS = [
  { from: 0.9, to: 1.95, height: 0.6, start: 0.06, end: 0.36 },
  { from: 2.6, to: 3.95, height: 1, start: 0.5, end: 0.92 },
  { from: 6.9, to: 8.15, height: 0.86, start: 0.9, end: 0.52 },
  { from: 8.8, to: 9.75, height: 0.48, start: 0.38, end: 0.1 },
];
const ROUND = 12.5;
/** The sky moves less often than the sea, as slow things do, and costs less that way. */
const SKY_EVERY = 1 / 20;
/** In the middle of the highest leap. Shown to everyone who wants less motion. */
export const STILL_AT = 3.2;

/** Where Dolphin is at a moment. Between two leaps it swims below in one smooth curve. */
function placeAt(time: number): { x: number; y: number } {
  const now = ((time % ROUND) + ROUND) % ROUND;
  const next = LEAPS.findIndex(({ to }) => now < to);
  const leap = LEAPS[next];
  if (leap && now >= leap.from) {
    const part = (now - leap.from) / (leap.to - leap.from);
    return {
      x: leap.start + (leap.end - leap.start) * part,
      y: 4 * leap.height * part * (1 - part),
    };
  }
  const after = LEAPS[next === -1 ? 0 : next];
  const before = LEAPS[(next === -1 ? LEAPS.length : next) - 1] ?? LEAPS[LEAPS.length - 1];
  const start = next === 0 ? before.to - ROUND : before.to;
  const end = next === -1 ? after.from + ROUND : after.from;
  const length = end - start;
  const part = (now - start) / length;
  // Leaves one leap and enters the next as fast as it swims there.
  const down = (-4 * before.height * length) / (before.to - before.from);
  const up = (4 * after.height * length) / (after.to - after.from);
  const y = part * (1 - part) ** 2 * down - part ** 2 * (1 - part) * up;
  const speedOut = ((before.end - before.start) / (before.to - before.from)) * length;
  const speedIn = ((after.end - after.start) / (after.to - after.from)) * length;
  const [p2, p3] = [part ** 2, part ** 3];
  return {
    x:
      (2 * p3 - 3 * p2 + 1) * before.end +
      (p3 - 2 * p2 + part) * speedOut +
      (3 * p2 - 2 * p3) * after.start +
      (p3 - p2) * speedIn,
    y: Math.max(y, -0.7),
  };
}

/**
 * A sea whose waves are lines of tasks, with Dolphin leaping through it. `draw` shows one moment and
 * keeps nothing, so it can stop and go on at any time.
 */
export class Sea {
  private rows: Row[] = [];
  private width = 0;
  private height = 0;
  private horizon = 0;
  /** Where the words above end. */
  private ceiling = 0;
  private theme: Theme = 'light';
  private shades: string[] = [];
  private readonly scenery = new Scenery();
  private skyDrawnAt = -1;

  constructor(private readonly context: CanvasRenderingContext2D) {}

  resize(width: number, height: number, horizon: number, ceiling: number, sharpness: number): void {
    Object.assign(this, { width, height, horizon, ceiling, skyDrawnAt: -1 });
    this.scenery.resize(width, horizon, ceiling, sharpness);
    this.rows = [];
    for (let depth = height - horizon + 40; depth > 3; ) {
      const size = SCALE * depth;
      const index = this.rows.length;
      this.rows.push({
        depth,
        size,
        near: depth / this.waterline,
        start: hash(index * 31 + 5) * 900,
        ...this.piecesFor(index, size),
      });
      depth -= Math.max(4.6, size * 0.9);
    }
    this.rows.reverse();
  }

  setTheme(theme: Theme): void {
    this.theme = theme;
    this.scenery.setNight(theme === 'dark');
    this.skyDrawnAt = -1;
    this.shades = shadesOf(COLOURS[theme].sea);
  }

  /** How far below the horizon Dolphin swims. */
  private get waterline(): number {
    return (this.height - this.horizon) * 0.42;
  }

  private piecesFor(row: number, size: number): { pieces: Piece[]; length: number } {
    if (size < LEAST_SIZE) return { pieces: [], length: 1 };
    const { context } = this;
    const pieces: Piece[] = [];
    const isBent = size >= BENDS_FROM;
    let x = 0;
    context.font = `500 ${size}px ${FONT}`;
    for (let index = 0; index < 6; index++) {
      const task = TASKS[(row * 7 + index) % TASKS.length];
      const parts =
        isBent && 'Segmenter' in Intl
          ? Array.from(new Intl.Segmenter('hi').segment(task), ({ segment }) => segment)
          : (task.match(/\S+\s*/g) ?? []);
      for (const text of parts) {
        const { width } = context.measureText(text);
        if (text.trim()) pieces.push({ text, x, width });
        x += width - size * 0.012;
      }
      x += size;
    }
    return { pieces, length: x };
  }

  draw(time: number, pointer: Pointer): void {
    const { context, width, height } = this;
    if (width <= 0 || height <= 0) return;
    context.clearRect(0, 0, width, height);
    if (this.skyDrawnAt < 0 || Math.abs(time - this.skyDrawnAt) >= SKY_EVERY) {
      this.scenery.draw(time);
      this.skyDrawnAt = time;
    }
    const { canvas } = this.scenery;
    if (canvas.width > 0 && canvas.height > 0) {
      context.drawImage(canvas, 0, 0, width, (canvas.height / canvas.width) * width);
    }
    let isDolphinShown = false;
    for (const row of this.rows) {
      if (!isDolphinShown && row.near > 1) {
        this.drawDolphin(time);
        isDolphinShown = true;
      }
      this.drawRow(row, time, pointer);
    }
    this.drawSpray(time);
  }

  private wave(x: number, near: number, time: number): number {
    return (
      0.5 * Math.sin(x * 0.0056 + near * 5.2 + time * 0.95) +
      0.32 * Math.sin(x * 0.0121 - near * 8.3 + time * 1.45 + 1.3) +
      0.2 * Math.sin(x * 0.0033 + near * 13 - time * 0.6 + 4)
    );
  }

  /** Rings around the places where Dolphin came out or went in. */
  private ripple(x: number, near: number, time: number): number {
    let sum = 0;
    for (const { age, x: from, force } of this.splashes(time)) {
      const distance = Math.hypot(x - from, (near - 1) * this.waterline * 2.4);
      const spread = (distance - 40 - 260 * age) / (70 + 60 * age);
      if (Math.abs(spread) > 3) continue;
      sum += force * 1.9 * Math.exp(-age * 1.6 - spread ** 2) * Math.cos(spread * 2.4) * smooth(0, 0.12, age);
    }
    return sum;
  }

  private splashes(time: number): { age: number; x: number; force: number; seed: number }[] {
    const now = ((time % ROUND) + ROUND) % ROUND;
    return LEAPS.flatMap(({ from, to, height, start, end }, index) => [
      { age: now - from, x: this.across(start), force: 0.5 + height * 0.4, seed: index * 211 + 7 },
      { age: now - to, x: this.across(end), force: 0.5 + height * 0.6, seed: index * 211 + 101 },
    ]).filter(({ age }) => age >= 0 && age < 2.2);
  }

  /** On a wide screen Dolphin stays beside the words, and on a narrow one it has the whole width. */
  private across(share: number): number {
    const from = this.width >= 1024 ? 0.46 : 0.08;
    return (from + share * (0.95 - from)) * this.width;
  }

  private drawRow({ depth, size, near, start, pieces, length }: Row, time: number, pointer: Pointer) {
    const { context, width, shades } = this;
    const base = this.horizon + depth;
    const drift = time * 9 * near;
    const swell = size * 0.6;
    const glint = COLOURS[this.theme].glint;
    const heightAt = (x: number) => {
      const lift =
        pointer.strength *
        1.5 *
        Math.exp(-(((x - pointer.x) / 130) ** 2) - ((base - pointer.y) / 70) ** 2);
      return this.wave((x + drift) / near, near, time) + this.ripple(x, near, time) + lift;
    };
    const colour = (rise: number, x: number, id: number) => {
      const grain = hash(id * 13 + Math.round(depth));
      const isLit = rise > 0.1 && grain > 1 - 0.55 * this.scenery.lightOn(x, depth);
      const light = 0.34 + 0.36 * rise + (grain - 0.5) * 0.14;
      return isLit ? glint : shades[Math.round(Math.max(0, Math.min(1, light)) * (SHADES - 1))];
    };
    context.globalAlpha = smooth(-4, 26, depth);

    if (pieces.length === 0) {
      const step = Math.max(7, size * 1.1);
      const first = Math.floor(drift / step);
      for (let index = first; index * step - drift < width + step; index++) {
        const x = index * step - drift;
        const rise = heightAt(x);
        context.fillStyle = colour(rise, x, index);
        context.beginPath();
        context.arc(x, base - rise * swell, Math.max(0.7, size * (0.2 + 0.07 * rise)), 0, 7);
        context.fill();
      }
      context.globalAlpha = 1;
      return;
    }

    context.font = `500 ${size}px ${FONT}`;
    const offset = start + drift;
    const firstLap = Math.floor(offset / length);
    context.save();
    for (let lap = firstLap; lap * length - offset < width; lap++) {
      pieces.forEach(({ text, x: at, width: wide }, index) => {
        const x = lap * length - offset + at;
        if (x > width || x + wide < 0) return;
        const middle = x + wide / 2;
        const rise = heightAt(middle);
        const slope = ((heightAt(middle - 12) - heightAt(middle + 12)) * swell) / 24;
        context.save();
        context.translate(middle, base - rise * swell);
        context.rotate(Math.round(slope / TILT) * TILT);
        context.fillStyle = colour(rise, middle, index + lap * 997);
        context.fillText(text, -wide / 2, 0);
        context.restore();
      });
    }
    context.restore();
    context.globalAlpha = 1;
  }

  private drawDolphin(time: number): void {
    const { context, width, height } = this;
    const { ground, dolphin, under } = COLOURS[this.theme];
    const water = this.horizon + this.waterline;
    const length = Math.max(170, Math.min(310, width * 0.21));
    // On a narrow screen the words above have the whole width, and Dolphin stays under them.
    const reach =
      width >= 1024
        ? Math.min(260, this.horizon * 0.42)
        : Math.min(125, water - this.ceiling - length * 0.38);
    const at = (moment: number) => {
      const { x, y } = placeAt(moment);
      return { x: this.across(x), y: y * reach };
    };
    const here = at(time);
    const [before, after] = [at(time - 0.02), at(time + 0.02)];
    const speedX = (after.x - before.x) / 0.04;
    const speedY = (after.y - before.y) / 0.04;
    const inAir = smooth(-90, 130, here.y);
    const facing = speedX >= 0 ? 1 : -1;
    const dot = 0.6;
    // One unit of a pose, and one dot, in pixels.
    const unit = length / 28;
    const cell = unit * dot;
    // The dots stand on a grid that does not move with Dolphin, as on a screen of lamps.
    const left = Math.floor((here.x - 22 * unit) / cell) * cell;
    const top = Math.floor((water - here.y - 17 * unit) / cell) * cell;
    const pose: Pose = {
      x: (here.x - left) / unit,
      y: (water - here.y - top) / unit,
      length: 28,
      angle: Math.max(-1.2, Math.min(1.2, Math.atan2(-speedY, Math.max(260, Math.abs(speedX))))),
      bend: -0.35 - 1.35 * inAir,
      beat: 0.36 - 0.16 * inAir,
      phase: time * 8,
      facing,
      isEyeOpen: true,
    };
    const dots = drawDolphin(pose, [], dot).map((path) => new Path2D(path));

    const surface = new Path2D();
    surface.moveTo(0, 0);
    for (let x = 0; x <= width; x += 24) {
      const rise = this.wave(x + time * 9, 1, time) + this.ripple(x, 1, time);
      surface.lineTo(x, water - rise * SCALE * this.waterline * 0.6);
    }
    surface.lineTo(width, 0);
    surface.closePath();

    const show = (colour: string, grow: number) => {
      context.save();
      context.translate(left, top);
      context.scale(cell, cell);
      context.lineCap = 'round';
      context.strokeStyle = colour;
      dots.forEach((path, index) => {
        context.lineWidth = grow || DOT_SIZES[index];
        context.stroke(path);
      });
      context.restore();
    };
    // Below the water it is only a shade.
    context.save();
    context.beginPath();
    context.rect(0, water - 30, width, height);
    context.clip();
    context.globalAlpha = 0.3 * smooth(-reach * 0.75, 0, here.y);
    show(under, 0);
    context.restore();
    context.save();
    context.clip(surface);
    // The words behind it do not show between its dots.
    show(ground, 1.7);
    show(dolphin, 0);
    context.restore();
  }

  /** What leaps out of a sea of words is letters. */
  private drawSpray(time: number): void {
    const { context } = this;
    const water = this.horizon + this.waterline;
    const { dolphin, under } = COLOURS[this.theme];
    for (const { age, x: from, force, seed } of this.splashes(time)) {
      if (age > 1) continue;
      for (let index = 0; index < 18 * force; index++) {
        const [side, push, letter, scale] = [0, 1, 2, 3].map((n) => hash(seed + index * 5 + n));
        const up = (190 + 330 * push * push) * Math.sqrt(force);
        const y = up * age - 0.5 * 1050 * age * age;
        if (y < -8) continue;
        context.save();
        context.globalAlpha = smooth(-8, 18, y);
        context.translate(from + (side - 0.5) * (70 + 380 * age), water - y);
        context.rotate((push - 0.5) * 8 * age);
        context.font = `600 ${8 + 14 * scale * scale}px ${FONT}`;
        context.fillStyle = index % 3 ? under : dolphin;
        context.fillText(SPRAY[Math.floor(letter * SPRAY.length)], 0, 0);
        context.restore();
      }
    }
  }
}
