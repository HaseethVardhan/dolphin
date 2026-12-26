/// <reference types="node" />

import assert from 'node:assert/strict';
import { it } from 'node:test';

import { RISE } from '@/components/chat/rise';
import { springPoints } from '@/lib/spring';

it('goes from 0 to 1, and swings past its end only a little', () => {
  for (const damping of [0.7, 0.8, RISE.damping]) {
    const points = springPoints(damping);
    const furthest = Math.max(...points);
    assert.equal(points[0], 0);
    assert.equal(points.at(-1), 1);
    assert.ok(Math.abs((points.at(-2) ?? 0) - 1) < 0.01, `${damping} has not come to rest`);
    assert.ok(furthest >= 1 && furthest < 1.06, `${damping} goes to ${furthest}`);
  }
});
