/// <reference types="node" />

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DOT_SIZES, drawDolphin, gridOf, REST } from '@/components/dolphin/body';
import { createSwimmer, type Mood, startTrick, swim } from '@/components/dolphin/swim';

const FRAME = 1 / 30;
const DOT = /^M(\d+)\.5 (\d+)\.5h\.01$/;

function countDots(paths: string[], dot = 1): number {
  const { columns, rows } = gridOf(dot);
  const dots = paths.join('').match(/M[^M]+/g) ?? [];
  for (const mark of dots) {
    const [, column, row] = DOT.exec(mark) ?? assert.fail(`not a dot: ${mark}`);
    assert.ok(Number(column) < columns && Number(row) < rows, `off the grid: ${mark}`);
  }
  return dots.length;
}

describe('Dolphin', () => {
  it('has one path for each size of dot', () => {
    assert.equal(drawDolphin(REST).length, DOT_SIZES.length);
    assert.ok(countDots(drawDolphin(REST)) > 200);
  });

  for (const mood of ['idle', 'thinking', 'writing', 'asleep', 'lost'] satisfies Mood[]) {
    it(`stays on the grid while ${mood}, and never piles up drops`, () => {
      const swimmer = createSwimmer();
      for (let frame = 0; frame < 1800; frame++) {
        const pose = swim(swimmer, FRAME, mood);
        for (const dot of [1, 1.3]) countDots(drawDolphin(pose, swimmer.drops, dot), dot);
        assert.ok(swimmer.drops.length < 60);
      }
    });
  }

  it('is whole again soon after any mood or trick', () => {
    const swimmer = createSwimmer();
    for (const mood of ['thinking', 'writing', 'asleep', 'lost'] satisfies Mood[]) {
      for (let frame = 0; frame < 100; frame++) swim(swimmer, FRAME, mood);
      swimmer.nextTrickAt = Infinity;
      startTrick(swimmer);
      for (let frame = 0; frame < 120; frame++) {
        swim(swimmer, FRAME, 'idle');
        swimmer.nextTrickAt = Infinity;
      }
      assert.ok(countDots(drawDolphin(swim(swimmer, FRAME, 'idle'))) > 200, `after ${mood}`);
      assert.ok(Math.abs(swimmer.spin) < 0.1);
    }
  });

  it('flips when it has finished writing', () => {
    const swimmer = createSwimmer();
    swim(swimmer, FRAME, 'writing');
    swim(swimmer, FRAME, 'idle');
    assert.equal(swimmer.trick, 'flip');
  });

  it('closes its eyes only to blink or sleep', () => {
    const swimmer = createSwimmer();
    let closed = 0;
    for (let frame = 0; frame < 900; frame++) {
      if (!swim(swimmer, FRAME, 'idle').isEyeOpen) closed += 1;
    }
    assert.ok(closed > 0 && closed < 90, `${closed} of 900 frames`);
    assert.equal(swim(swimmer, FRAME, 'asleep').isEyeOpen, false);
  });
});
