import { Boat, bowOf } from '@/components/landing/boat';
import { type Float, Scenery } from '@/components/landing/scenery';
import { COVER, swimmerAt } from '@/components/landing/swimmer';
import { COLOURS, DAY, hash, NIGHT, rideAt, SCALE, SHADES, shadesOf, smooth, type Theme, waveAt } from '@/components/landing/water';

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
/** Words smaller than this are only dots. */
const LEAST_SIZE = 9;
/** From this size on, a wave bends a word instead of tilting it. */
const BENDS_FROM = 20;
/**
 * Words tilt in steps this large, in radians. A browser draws a letter anew for each angle it has not
 * seen, and with an angle for every letter the page fell to 20 frames a second.
 */
const TILT = 0.07;
/** How far the paper boat is below the horizon. */
const BOAT_DEPTH = 26;
const SPRAY = [...'aeknrst', 'क', 'म', 'र', 'ल', 'आ'];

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

/** How high the calm water stands along something that floats, in the picture. */
export function floatLineOf(width: number, horizon: number): number {
  return horizon + (width >= 1024 ? 62 : 46);
}

/** Each leap: when it starts and ends, how high it is, and where, as shares of the height and width. */
const LEAPS = [
  { from: 0.9, to: 1.95, height: 0.6, start: 0.06, end: 0.36 },
  { from: 2.6, to: 3.95, height: 1, start: 0.5, end: 0.92 },
  { from: 6.9, to: 8.15, height: 0.86, start: 0.9, end: 0.52 },
  { from: 8.8, to: 9.75, height: 0.48, start: 0.38, end: 0.1 },
];
/** Beside something that floats there is one, in the open water, and it is over before the work comes out. */
const LEAPS_BESIDE_FLOAT = [{ from: 1.5, to: 2.75, height: 0.8, start: 0.12, end: 0.88 }];
/** After this many seconds Dolphin starts its leaps again. */
export const ROUND = 12.5;
/** The sky moves less often than the sea, as slow things do, and costs less that way. */
const SKY_EVERY = 1 / 20;
/** In the middle of the highest leap. Shown to everyone who wants less motion. */
export const STILL_AT = 3.2;
/** When Dolphin is below, and only the finished work is to be seen. */
export const STILL_BESIDE_FLOAT_AT = 6;

/** Where Dolphin is at a moment. Between two leaps it swims below in one smooth curve. */
function placeAt(time: number, leaps: typeof LEAPS): { x: number; y: number } {
  const now = ((time % ROUND) + ROUND) % ROUND;
  const next = leaps.findIndex(({ to }) => now < to);
  const leap = leaps[next];
  if (leap && now >= leap.from) {
    const part = (now - leap.from) / (leap.to - leap.from);
    return {
      x: leap.start + (leap.end - leap.start) * part,
      y: 4 * leap.height * part * (1 - part),
    };
  }
  const after = leaps[next === -1 ? 0 : next];
  const before = leaps[(next === -1 ? leaps.length : next) - 1] ?? leaps[leaps.length - 1];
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
  private readonly boat = new Boat();
  private skyDrawnAt = -1;

  constructor(private readonly context: CanvasRenderingContext2D) {}

  resize(width: number, height: number, horizon: number, ceiling: number, sharpness: number): void {
    Object.assign(this, { width, height, horizon, ceiling, skyDrawnAt: -1 });
    this.scenery.resize(width, horizon, ceiling, sharpness);
    this.boat.resize(width >= 1024 ? 4.5 : 3.5, sharpness);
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

  /** Something from the page that lies in the water, at these places in the picture. */
  setFloat(float: Float | null): void {
    this.scenery.float = float;
  }

  /** How the water moves it, and where the water reaches along it: `surfaceAt` is a height in the picture. */
  floatAt(time: number): { heave: number; tilt: number; surfaceAt: (x: number) => number } {
    const { heave, tilt } = rideAt(0, time * 0.8, 3);
    const water = floatLineOf(this.width, this.horizon);
    return {
      heave: heave * 5,
      tilt: tilt * 0.09,
      surfaceAt: (x) => water - 3.4 * waveAt(x * 2.2, 0.5, time * 1.3),
    };
  }

  /** What of it is below the water is only a shade, as Dolphin is there. */
  private drawFloatBelow(time: number): void {
    const { context, theme, scenery } = this;
    if (!scenery.float) return;
    const { surfaceAt } = this.floatAt(time);
    const { left, right } = scenery.float;
    context.fillStyle = COLOURS[theme].under;
    for (let down = 6; down < 150; down += 6) {
      context.globalAlpha = 0.3 * (1 - down / 150);
      context.beginPath();
      for (const x of [left + 2, left + 8, right - 8, right - 2]) {
        const y = surfaceAt(x) + down;
        context.moveTo(x + 2.3, y);
        context.arc(x, y, 2.3, 0, 7);
      }
      context.fill();
    }
    context.globalAlpha = 1;
  }

  /** Small waves break where it comes out of the water. */
  private drawFoam(time: number): void {
    const { context, scenery } = this;
    if (!scenery.float) return;
    const { surfaceAt } = this.floatAt(time);
    const { left, right } = scenery.float;
    context.fillStyle = this.shades[12];
    context.beginPath();
    for (let x = left - 18; x <= right + 18; x += 7) {
      const end = Math.min(1, (x - left + 26) / 26, (right + 26 - x) / 26);
      const radius = (2.7 + 0.9 * Math.sin(x * 0.4 + time * 2.4)) * end;
      const y = surfaceAt(x) + 2.5;
      context.moveTo(x + radius, y);
      context.arc(x, y, radius, 0, 7);
    }
    context.fill();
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
    let isBoatShown = false;
    const bow = bowOf(BOAT_DEPTH, this.boatSize);
    for (const row of this.rows) {
      if (!isBoatShown && row.depth > bow && this.hasBoat) {
        this.drawBoat(time);
        isBoatShown = true;
      }
      if (!isDolphinShown && row.near > 1) {
        this.drawDolphin(time);
        isDolphinShown = true;
      }
      this.drawRow(row, time, pointer);
    }
    this.drawFloatBelow(time);
    this.drawFoam(time);
    this.drawSpray(time);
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
    return this.leaps.flatMap(({ from, to, height, start, end }, index) => [
      { age: now - from, x: this.across(start), force: 0.5 + height * 0.4, seed: index * 211 + 7 },
      { age: now - to, x: this.across(end), force: 0.5 + height * 0.6, seed: index * 211 + 101 },
    ]).filter(({ age }) => age >= 0 && age < 2.2);
  }

  /** On a phone what floats takes the whole width, and Dolphin is in it. */
  private get leaps(): typeof LEAPS {
    if (!this.scenery.float) return LEAPS;
    return this.width >= 1024 ? LEAPS_BESIDE_FLOAT : [];
  }

  /** On a wide screen Dolphin stays beside the words, and on a narrow one it has the whole width. */
  private across(share: number): number {
    const { float } = this.scenery;
    if (float) return this.width * 0.47 + share * (float.left - this.width * 0.47);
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
      return waveAt((x + drift) / near, near, time) + this.ripple(x, near, time) + lift;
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

  /** On a phone there is no room for it beside what floats there. */
  private get hasBoat(): boolean {
    return this.width >= 1024 || this.scenery.float === null;
  }

  private get boatSize(): number {
    return this.width >= 1024 ? 0.86 : Math.min(0.7, this.scenery.gap / 130);
  }

  private drawBoat(time: number): void {
    const { context, width, horizon, theme, boatSize: size } = this;
    const x = width * (width >= 1024 ? 0.415 : 0.2);
    const { heave, tilt, surge } = rideAt(x, time);
    const { ink } = theme === 'dark' ? NIGHT : DAY;
    this.boat.draw(
      context,
      { x: x + surge * size, y: horizon + BOAT_DEPTH, size, heave: heave * 6 * size, tilt },
      { ink, ground: COLOURS[theme].ground, foam: this.shades[theme === 'dark' ? 13 : 9] },
      time,
    );
  }

  private drawDolphin(time: number): void {
    if (this.leaps.length === 0) return;
    const { context, width, height } = this;
    const { ground, dolphin, under } = COLOURS[this.theme];
    const water = this.horizon + this.waterline;
    const length = Math.max(170, Math.min(this.scenery.float ? 220 : 310, width * 0.21));
    // On a narrow screen the words above have the whole width, and Dolphin stays under them.
    const reach =
      width >= 1024
        ? Math.min(260, this.horizon * 0.42)
        : Math.min(125, water - this.ceiling - length * 0.38);
    const at = (moment: number) => {
      const { x, y } = placeAt(moment, this.leaps);
      return { x: this.across(x), y: y * reach };
    };
    const here = at(time);
    const [before, after] = [at(time - 0.02), at(time + 0.02)];
    const speedX = (after.x - before.x) / 0.04;
    const speedY = (after.y - before.y) / 0.04;
    const inAir = smooth(-90, 130, here.y);
    const facing = speedX >= 0 ? 1 : -1;
    const show = swimmerAt(
      { x: here.x, y: water - here.y, length },
      {
        angle: Math.max(-1.2, Math.min(1.2, Math.atan2(-speedY, Math.max(260, Math.abs(speedX))))),
        bend: -0.35 - 1.35 * inAir,
        beat: 0.36 - 0.16 * inAir,
        phase: time * 8,
        facing,
      },
    );

    const surface = new Path2D();
    surface.moveTo(0, 0);
    for (let x = 0; x <= width; x += 24) {
      const rise = waveAt(x + time * 9, 1, time) + this.ripple(x, 1, time);
      surface.lineTo(x, water - rise * SCALE * this.waterline * 0.6);
    }
    surface.lineTo(width, 0);
    surface.closePath();

    // Below the water it is only a shade.
    context.save();
    context.beginPath();
    context.rect(0, water - 30, width, height);
    context.clip();
    context.globalAlpha = 0.3 * smooth(-reach * 0.75, 0, here.y);
    show(context, under);
    context.restore();
    context.save();
    context.clip(surface);
    // The words behind it do not show between its dots.
    show(context, ground, COVER);
    show(context, dolphin);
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
