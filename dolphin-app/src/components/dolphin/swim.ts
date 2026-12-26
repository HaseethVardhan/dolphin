import { AHEAD, COLUMNS, type Drop, type Pose, REST, ROWS } from '@/components/dolphin/body';

/**
 * What Dolphin is doing, told by how it moves:
 * - `idle`: floats, and does something for fun now and then.
 * - `thinking`: swims in circles.
 * - `writing`: swims ahead, with bubbles behind it. In a call it is what it does while it speaks.
 * - `listening`: stays where it is and keeps its eyes on the user, without any tricks.
 * - `asleep`: rests with its eyes closed, while a reply is paused.
 * - `lost`: looks around, while there is no connection.
 */
export type Mood = 'idle' | 'thinking' | 'writing' | 'listening' | 'asleep' | 'lost';

const TRICKS = { flip: 1.3, dive: 2.3, turn: 0.7, nod: 1.1, spout: 1.4, wiggle: 0.9 };
type Trick = keyof typeof TRICKS;
const TRICK_NAMES = Object.keys(TRICKS) as Trick[];

interface MovingDrop extends Drop {
  speedX: number;
  speedY: number;
  gravity: number;
  fade: number;
}

export interface Swimmer {
  time: number;
  lastMood: Mood;
  pose: Pose;
  heading: 1 | -1;
  spin: number;
  trick: Trick | null;
  trickTime: number;
  nextTrickAt: number;
  nextBlinkAt: number;
  nextBubbleAt: number;
  nextLookAt: number;
  drops: MovingDrop[];
}

export function createSwimmer(): Swimmer {
  return {
    time: 0,
    lastMood: 'idle',
    pose: { ...REST },
    heading: 1,
    spin: 0,
    trick: null,
    trickTime: 0,
    nextTrickAt: 2.5,
    nextBlinkAt: 1.8,
    nextBubbleAt: 0,
    nextLookAt: 0,
    drops: [],
  };
}

function between(least: number, most: number): number {
  'worklet';
  return least + Math.random() * (most - least);
}

/** Starts and ends slowly. */
function smooth(part: number): number {
  'worklet';
  const clamped = Math.max(0, Math.min(1, part));
  return clamped * clamped * (3 - 2 * clamped);
}

export function startTrick(swimmer: Swimmer): void {
  'worklet';
  const others = TRICK_NAMES.filter((name) => name !== swimmer.trick);
  swimmer.trick = others[Math.floor(Math.random() * others.length)];
  swimmer.trickTime = 0;
  if (swimmer.trick === 'turn') swimmer.heading = swimmer.heading === 1 ? -1 : 1;
}

/** Moves Dolphin on by some seconds, and gives the pose to draw. */
export function swim(swimmer: Swimmer, seconds: number, mood: Mood): Pose {
  'worklet';
  const { pose, drops } = swimmer;
  swimmer.time += seconds;
  const { time } = swimmer;

  // Where the mood takes the body. It gets there gently, so any mood can follow any other.
  let x = COLUMNS / 2 + AHEAD * pose.facing;
  let y = REST.y + Math.sin(time * 1.1) * 0.8;
  let { length, bend, beat } = REST;
  let angle = REST.angle + Math.sin(time * 0.9) * 0.05;
  let pace = 3.2;
  if (mood === 'thinking') {
    swimmer.spin += seconds * 3.1;
    length = 27;
    bend = -2.5;
    beat = 0.24;
    pace = 9;
    x = COLUMNS / 2 + Math.sin(swimmer.spin) * 7;
    y = ROWS / 2 - Math.cos(swimmer.spin) * 7;
  } else {
    // Whole turns are dropped, so Dolphin does not have to unwind them.
    swimmer.spin = Math.atan2(Math.sin(swimmer.spin), Math.cos(swimmer.spin));
    swimmer.spin -= swimmer.spin * Math.min(1, seconds * 5);
    if (mood === 'writing') {
      angle = Math.sin(time * 1.7) * 0.07;
      bend = -0.55 + Math.sin(time * 1.7 + 1) * 0.2;
      beat = 0.34;
      pace = 9.5;
      y = 16.5 + Math.sin(time * 1.7) * 1.1;
    } else if (mood === 'asleep') {
      angle = 0.16;
      bend = -1.05;
      beat = 0.05;
      pace = 1.2;
      y = 18.5 + Math.sin(time * 0.8) * 1.2;
    } else if (mood === 'lost' && time > swimmer.nextLookAt) {
      swimmer.heading = swimmer.heading === 1 ? -1 : 1;
      swimmer.nextLookAt = time + between(1.1, 1.8);
    }
  }

  const ease = 1 - Math.exp(-seconds * 5);
  pose.x += (x - pose.x) * ease;
  pose.y += (y - pose.y) * ease;
  pose.length += (length - pose.length) * ease;
  pose.bend += (bend - pose.bend) * ease;
  pose.beat += (beat - pose.beat) * ease;
  pose.angle += (angle - pose.angle) * ease;
  pose.facing += (swimmer.heading - pose.facing) * (1 - Math.exp(-seconds * 9));
  pose.phase += seconds * pace;

  // A reply is done, which deserves a flip.
  if (mood === 'idle' && swimmer.lastMood === 'writing') {
    swimmer.trick = 'flip';
    swimmer.trickTime = 0;
  }
  swimmer.lastMood = mood;

  if (mood !== 'idle') {
    swimmer.trick = null;
    swimmer.nextTrickAt = time + between(2, 4);
  } else if (!swimmer.trick && time > swimmer.nextTrickAt) {
    startTrick(swimmer);
  }

  const shown: Pose = { ...pose, angle: pose.angle + swimmer.spin };
  if (swimmer.trick) {
    const { trick } = swimmer;
    swimmer.trickTime += seconds;
    const part = swimmer.trickTime / TRICKS[trick];
    const arc = Math.sin(Math.PI * Math.min(1, part));

    if (trick === 'flip') {
      shown.angle -= smooth(part) * Math.PI * 2;
      shown.bend -= arc * 1.1;
      shown.length -= arc * 5;
      shown.y += arc * 1.5;
    } else if (trick === 'dive') {
      if (part < 0.38) {
        const down = smooth(part / 0.38);
        shown.y += down * 32;
        shown.angle += Math.sin((Math.PI * down) / 2) * 1.05;
      } else if (part < 0.48) {
        shown.y += 40;
      } else {
        const up = smooth((part - 0.48) / 0.4);
        const settle = smooth((part - 0.74) / 0.26);
        shown.y += (1 - up) * 32 - Math.sin(Math.PI * up) * 3;
        shown.angle -= (1 - settle) * 0.95;
      }
    } else if (trick === 'nod') {
      shown.angle += Math.sin(part * Math.PI * 4) * 0.24 * (1 - part);
    } else if (trick === 'wiggle') {
      shown.beat += arc * 0.45;
      pose.phase += seconds * arc * 14;
    }

    const isSplash = trick === 'dive' && ((part > 0.24 && part < 0.36) || (part > 0.5 && part < 0.6));
    const isSpout = trick === 'spout' && part < 0.4;
    if (isSplash || isSpout) {
      for (let index = 0; index < 2; index++) {
        drops.push({
          x: isSplash ? 22 + between(-8, 8) : 22 + swimmer.heading * between(5.5, 7),
          y: isSplash ? 33 : 9.5,
          size: between(0.45, 0.95),
          speedX: isSplash ? between(-7, 7) : between(-5, 5),
          speedY: isSplash ? between(-26, -14) : between(-22, -14),
          gravity: 52,
          fade: 0.9,
        });
      }
    }
    if (part >= 1) {
      swimmer.trick = null;
      swimmer.nextTrickAt = time + between(3.5, 8);
    }
  }

  if ((mood === 'writing' || mood === 'asleep') && time > swimmer.nextBubbleAt) {
    const isAsleep = mood === 'asleep';
    swimmer.nextBubbleAt = time + (isAsleep ? between(0.9, 1.5) : between(0.1, 0.2));
    drops.push({
      x: COLUMNS / 2 + swimmer.heading * (isAsleep ? 17 : between(-6, 14)),
      y: isAsleep ? 14 : between(26, 30),
      size: isAsleep ? 0.7 : between(0.4, 0.8),
      speedX: isAsleep ? swimmer.heading * 0.8 : -swimmer.heading * between(14, 20),
      speedY: isAsleep ? -3.6 : 0,
      gravity: 0,
      fade: isAsleep ? 0.22 : 0.6,
    });
  }
  for (const drop of drops) {
    drop.x += drop.speedX * seconds;
    drop.y += drop.speedY * seconds;
    drop.speedY += drop.gravity * seconds;
    drop.size -= drop.fade * seconds;
  }
  swimmer.drops = drops.filter((drop) => drop.size > 0.1 && drop.y > -1 && drop.y < ROWS + 1);

  if (time > swimmer.nextBlinkAt + 0.13) swimmer.nextBlinkAt = time + between(2.2, 5.5);
  shown.isEyeOpen = mood !== 'asleep' && time < swimmer.nextBlinkAt;
  return shown;
}
