/// <reference types="node" />

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { Cascade } from './cascade';

describe('Cascade', () => {
  it('lets four bubbles that arrive together come one after another, in a little over a second', () => {
    const cascade = new Cascade();
    const waits = [1, 2, 3, 4].map(() => cascade.next(1_000));
    assert.deepEqual(waits, [160, 460, 760, 1060]);
    assert.ok(cascade.rest(1_000) < 1_300);
  });

  it('hurries when there are many', () => {
    const cascade = new Cascade();
    const waits = Array.from({ length: 12 }, () => cascade.next(0));
    assert.ok(waits.at(-1)! < 2_000);
    waits.reduce((before, wait) => (assert.ok(wait > before), wait));
  });

  it('goes on after the ones before, and starts calmly again after a pause', () => {
    const cascade = new Cascade();
    cascade.next(0);
    assert.equal(cascade.next(100), 360);
    assert.equal(cascade.next(5_000), 160);
    assert.equal(cascade.next(5_000), 460);
    assert.equal(new Cascade().rest(0), 0);
  });
});
