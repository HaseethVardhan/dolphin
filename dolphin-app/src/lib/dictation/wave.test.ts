import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { drawWave, GAP, strokesIn, WAVE_HEIGHT, withLevel } from '@/lib/dictation/wave';

const WIDTH = 180;
const strokes = (path: string) =>
  [...path.matchAll(/M([\d.]+) ([\d.]+)v([\d.]+)/g)].map(([, x, y, length]) => ({ x: +x, y: +y, length: +length }));

describe('the wave of a voice', () => {
  it('moves without a jump from one step to the next', () => {
    let levels = [0.9, 0.2, 0.6, 0, 0.4];
    const end = strokes(drawWave(levels, WIDTH, 1, 2, 1));
    levels = withLevel(levels, 0.5, 7, WIDTH);
    const start = strokes(drawWave(levels, WIDTH, 0, 2, 1));
    // The new one waits outside, and everything else is where it was.
    const inBoth = start.filter(({ x }) => end.some((other) => Math.abs(other.x - x) < 0.11));
    assert.ok(inBoth.length >= end.length - 1);
    for (const { x, length } of inBoth) {
      assert.ok(Math.abs(length - end.find((other) => Math.abs(other.x - x) < 0.11)!.length) < 0.6, `at ${x}`);
    }
  });

  it('stays inside, whatever it is given', () => {
    for (const level of [0, 1, 5]) {
      for (const step of [0, 0.5, 1]) {
        for (const { x, y, length } of strokes(drawWave(Array(60).fill(level), WIDTH, step, 9, 1))) {
          assert.ok(x > 1 && x < WIDTH - 1 && y >= 1 && y + length <= WAVE_HEIGHT - 1);
        }
      }
    }
    assert.equal(drawWave([], 0, 0.5, 1, 1), '');
  });

  it('is higher where the voice was louder, and dots where it was quiet', () => {
    const [quiet, loud] = [0, 0.8].map((level) => strokes(drawWave(Array(40).fill(level), WIDTH, 0.5, 0, 1)));
    assert.ok(quiet.every(({ length }) => length < 4));
    assert.ok(loud.filter(({ length }) => length > 12).length > 20);
  });

  it('fills the line from the side of the microphone', () => {
    const half = strokes(drawWave([], WIDTH, 0, 0, 0.5));
    assert.ok(half.length > 0 && half.length < WIDTH / GAP - 5);
    assert.ok(half.every(({ x }) => x > WIDTH / 3));
    assert.deepEqual(strokes(drawWave([], WIDTH, 0, 0, 0)), []);
  });

  it('keeps no more than can be seen', () => {
    let levels: number[] = [];
    for (let index = 0; index < 500; index += 1) levels = withLevel(levels, 1, index, WIDTH);
    assert.equal(levels.length, strokesIn(WIDTH));
    // As loud as it was, and still each its own.
    assert.ok(levels.every((level) => level >= 0.6 && level <= 1) && new Set(levels).size > 20);
  });
});
