/** The space that Dolphin moves in. Poses are measured in it, whatever the size of the dots. */
export const COLUMNS = 44;
export const ROWS = 34;
/** Dots come in this many sizes, and each size is one path. */
export const DOT_SIZES = [0.18, 0.34, 0.5, 0.64, 0.76, 0.86];
/** How much bigger they are when they run together, because Dolphin is too small to be seen as dots. */
export const SOLID = 1.7;

export interface Pose {
  /** The middle of the body. */
  x: number;
  y: number;
  length: number;
  /** Which way the head points, in radians. 0 is right, and down is positive. */
  angle: number;
  /** How much the body curves. Below 0 it arches like a leap. */
  bend: number;
  /** How far the tail beats, and where in the beat it is. */
  beat: number;
  phase: number;
  /** 1 faces right and -1 left. Between them Dolphin is turning around. */
  facing: number;
  isEyeOpen: boolean;
}

export interface Drop {
  x: number;
  y: number;
  /** From 0 to 1. */
  size: number;
}

/** The tail is longer than the head, so the body stands a little ahead of the middle. */
export const AHEAD = 5;

export const REST: Pose = {
  x: COLUMNS / 2 + AHEAD,
  y: 15.5,
  length: 31,
  angle: 0.04,
  bend: -1.25,
  beat: 0.18,
  phase: 0,
  facing: 1,
  isEyeOpen: true,
};

const SPINE = 60;
const ACROSS = 17;
const MIDDLE = 24;
// Half the thickness of the body, from the beak to the tail, as a share of its length.
const BACK = [
  [0, 0.02], [0.1, 0.03], [0.125, 0.042], [0.175, 0.118], [0.24, 0.148], [0.36, 0.158],
  [0.52, 0.132], [0.7, 0.076], [0.86, 0.034], [1, 0.022],
];
const BELLY = [
  [0, 0.02], [0.1, 0.032], [0.16, 0.066], [0.26, 0.118], [0.38, 0.132], [0.52, 0.112],
  [0.7, 0.056], [0.86, 0.028], [1, 0.02],
];
const EYE = { along: 0.205, up: 0.03 };

/** How many dots fit in the space, across and down. */
export function gridOf(dot: number): { columns: number; rows: number } {
  'worklet';
  return { columns: Math.round(COLUMNS / dot), rows: Math.round(ROWS / dot) };
}

/** How high Dolphin is when it is this wide. */
export function heightOf(width: number, dot: number): number {
  const { columns, rows } = gridOf(dot);
  return (width * rows) / columns;
}

function thickness(profile: number[][], along: number): number {
  'worklet';
  for (let index = 1; index < profile.length; index++) {
    const [end, to] = profile[index];
    if (along <= end) {
      const [start, from] = profile[index - 1];
      const part = (along - start) / (end - start);
      return from + (to - from) * part * part * (3 - 2 * part);
    }
  }
  return profile[profile.length - 1][1];
}

/**
 * Draws a pose as one SVG path for each size of dot. The body is a bent spine with flesh around it:
 * points all over it fall on a grid, and the more of them a cell catches, the bigger its dot.
 *
 * `dot` is how much of the space one dot stands for. Larger dots make a coarser, bolder Dolphin.
 */
export function drawDolphin(pose: Pose, drops: Drop[] = [], dot = 1): string[] {
  'worklet';
  const { length } = pose;
  const { columns, rows } = gridOf(dot);
  const amount = new Array<number>(columns * rows).fill(0);
  const light = new Array<number>(columns * rows).fill(0);
  const spineX: number[] = [];
  const spineY: number[] = [];
  const cosines: number[] = [];
  const sines: number[] = [];

  let x = 0;
  let y = 0;
  for (let index = 0; index <= SPINE; index++) {
    const along = index / SPINE;
    // The beak keeps its head up while the body bends.
    const lift = along < 0.2 ? (0.2 - along) * 1.6 * Math.min(0, pose.bend) * 0.45 : 0;
    const angle =
      pose.angle +
      pose.bend * (along - 0.4) +
      lift +
      pose.beat * Math.pow(along, 1.6) * Math.sin(pose.phase - along * 4.6);
    spineX.push(x);
    spineY.push(y);
    cosines.push(Math.cos(angle));
    sines.push(Math.sin(angle));
    x -= (cosines[index] * length) / SPINE;
    y -= (sines[index] * length) / SPINE;
  }
  const middleX = spineX[MIDDLE];
  const middleY = spineY[MIDDLE];

  function cellAt(index: number, up: number, back: number): number {
    const pointX = spineX[index] + sines[index] * up - cosines[index] * back;
    const pointY = spineY[index] - cosines[index] * up - sines[index] * back;
    const column = Math.floor((pose.x + (pointX - middleX) * pose.facing) / dot);
    const row = Math.floor((pose.y + pointY - middleY) / dot);
    const isOnGrid = column >= 0 && row >= 0 && column < columns && row < rows;
    return isOnGrid ? row * columns + column : -1;
  }

  function put(index: number, up: number, back: number, weight: number, shade: number) {
    const cell = cellAt(index, up, back);
    if (cell >= 0) {
      amount[cell] += weight / (dot * dot);
      light[cell] += (weight * shade) / (dot * dot);
    }
  }

  function putFin(start: number, end: number, side: number, height: number, sweep: number, shade: number) {
    const root = Math.round((start + (end - start) * 0.55) * SPINE);
    const base = thickness(side > 0 ? BACK : BELLY, root / SPINE) * 0.8;
    const weight = (((end - start) * length) / 12) * ((height * length) / 12) * 1.3;
    for (let i = 0; i < 12; i++) {
      for (let j = 0; j < 12; j++) {
        const reach = (j + 0.5) / 12;
        const narrow = 1 - Math.pow(reach, 0.8);
        const back = ((i + 0.5) / 12 - 0.55) * (end - start) * narrow + sweep * Math.pow(reach, 1.5);
        put(root, side * (base + height * reach) * length, back * length, weight * narrow, shade);
      }
    }
  }

  for (let index = 0; index <= SPINE; index++) {
    const back = thickness(BACK, index / SPINE) * length;
    const belly = thickness(BELLY, index / SPINE) * length;
    const weight = ((back + belly) / ACROSS) * (length / SPINE);
    for (let step = 0; step < ACROSS; step++) {
      const down = (step + 0.5) / ACROSS;
      // The belly is pale, so its dots are small.
      const shade = down < 0.62 ? 1 : 1 - ((down - 0.62) / 0.38) * 0.66;
      put(index, back - (back + belly) * down, 0, weight, shade);
    }
  }
  putFin(0.43, 0.6, 1, 0.12, 0.1, 1);
  putFin(0.3, 0.4, -1, 0.15, 0.1 + Math.sin(pose.phase * 0.5) * 0.02, 0.7);

  // The tail: a crescent, seen a little from above.
  for (let i = 0; i < 28; i++) {
    const side = i < 14 ? 1 : -1;
    const reach = ((i % 14) + 0.5) / 14;
    const width = 0.095 * (1 - reach * 0.7);
    const weight = ((0.145 * length) / 14) * ((width * length) / 8) * 1.2;
    for (let j = 0; j < 8; j++) {
      const back = reach * reach * 0.11 - 0.02 + reach * 0.03 + ((j + 0.5) / 8 - 0.5) * width;
      put(SPINE, side * reach * 0.145 * length, back * length, weight, 1);
    }
  }

  const eye = pose.isEyeOpen ? cellAt(Math.round(EYE.along * SPINE), EYE.up * length, 0) : -1;
  const paths = DOT_SIZES.map(() => '');
  for (let cell = 0; cell < amount.length; cell++) {
    if (amount[cell] < 0.12 || cell === eye) continue;
    const size = Math.sqrt(Math.min(1, amount[cell])) * (light[cell] / amount[cell]);
    const path = Math.min(DOT_SIZES.length - 1, Math.floor(size * DOT_SIZES.length));
    // A line without length has round ends only, which makes a dot.
    paths[path] += `M${cell % columns}.5 ${Math.floor(cell / columns)}.5h.01`;
  }
  for (const drop of drops) {
    const column = Math.floor(drop.x / dot);
    const row = Math.floor(drop.y / dot);
    if (column < 0 || row < 0 || column >= columns || row >= rows) continue;
    if (amount[row * columns + column] >= 0.12) continue;
    const path = Math.min(DOT_SIZES.length - 1, Math.floor(drop.size * DOT_SIZES.length));
    paths[path] += `M${column}.5 ${row}.5h.01`;
  }
  return paths;
}
