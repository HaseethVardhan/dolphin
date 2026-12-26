/// <reference types="node" />

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { nextShown } from './reveal';

const TEXT = 'Rivers begin high in the mountains, where rain and snow collect into small streams.';

function reveal(text: string, isWhole: boolean, stepMs = 48): number[] {
  const stops = [0];
  while (stops.length < 1_000) {
    const next = nextShown(text, stops.at(-1)!, stepMs, isWhole);
    if (next === stops.at(-1)) break;
    stops.push(next);
  }
  return stops;
}

describe('nextShown', () => {
  it('shows whole words only, a few at a time, until all of it is there', () => {
    const stops = reveal(TEXT, true);
    assert.equal(stops.at(-1), TEXT.length);
    assert.ok(stops.length > 8);
    for (const stop of stops.slice(1, -1)) assert.equal(TEXT[stop], ' ');
  });

  it('holds back a last word that may be only half there', () => {
    assert.equal(TEXT.slice(0, reveal('Rivers beg', false).at(-1)), 'Rivers ');
    assert.equal(reveal('Rivers beg', true).at(-1), 10);
    assert.equal(reveal('Rivers begin.', false).at(-1), 13);
  });

  it('never shows less than before', () => {
    assert.equal(nextShown('Rivers begin', 12, 48, false), 12);
    assert.equal(nextShown('Rivers beginning', 12, 48, false), 12);
  });

  it('keeps up with a model that is far ahead', () => {
    const long = 'word '.repeat(4_000);
    let shown = 0;
    for (let ms = 0; ms < 3_000; ms += 48) shown = nextShown(long, shown, 48, false);
    assert.ok(long.length - shown < 200);
  });

  it('shows everything at once after a long time away', () => {
    assert.equal(nextShown(TEXT, 0, 60_000, true), TEXT.length);
  });

  it('goes on in text without spaces, and never cuts an emoji in half', () => {
    const text = '😀'.repeat(200);
    for (const stop of reveal(text, false)) assert.equal(stop % 2, 0);
    assert.ok(reveal(text, false).at(-1)! > text.length - 30);
  });
});
