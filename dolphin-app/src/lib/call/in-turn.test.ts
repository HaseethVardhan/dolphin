import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { CallAudio } from '@/lib/call/audio-types';
import { inTurn } from '@/lib/call/in-turn';

const later = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('inTurn', () => {
  /** A microphone that opens when the test says so, and writes down when it is opened and closed. */
  function setUp() {
    const log: string[] = [];
    const open = (name: string) => {
      let allow = () => {};
      let refuse = () => {};
      const allowed = new Promise<void>((resolve, reject) => {
        allow = resolve;
        refuse = () => reject(new Error('refused'));
      });
      const opening = inTurn(async () => {
        log.push(`${name} asks`);
        await allowed;
        return { close: () => log.push(`${name} closes`) } as unknown as CallAudio;
      });
      return { opening, allow, refuse };
    };
    return { log, open };
  }

  it('opens at once when nothing else is being opened, or a browser would not take it for a tap', async () => {
    const { log, open } = setUp();
    const first = open('call');
    assert.deepEqual(log, ['call asks']);
    first.allow();
    await first.opening;
    await later();
    open('dictation').allow();
    assert.deepEqual(log, ['call asks', 'dictation asks']);
    await later();
  });

  it('lets one that nobody wants any more open and close before the next one', async () => {
    const { log, open } = setUp();
    const dictation = open('dictation');
    // The user has gone on to a call, so it is closed as soon as it is there.
    void dictation.opening.then((audio) => audio.close());
    const call = open('call');
    call.allow();
    await later();
    assert.deepEqual(log, ['dictation asks']);
    dictation.allow();
    await call.opening;
    assert.deepEqual(log, ['dictation asks', 'dictation closes', 'call asks']);
    await later();
  });

  it('goes on after one that did not open', async () => {
    const { log, open } = setUp();
    const first = open('first');
    const next = open('next');
    const last = open('last');
    first.refuse();
    next.allow();
    last.allow();
    await assert.rejects(first.opening, /refused/);
    await Promise.all([next.opening, last.opening]);
    assert.deepEqual(log, ['first asks', 'next asks', 'last asks']);
  });
});
