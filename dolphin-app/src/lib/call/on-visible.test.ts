import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import { onVisible } from '@/lib/call/on-visible';

describe('onVisible', () => {
  afterEach(() => Reflect.deleteProperty(globalThis, 'document'));

  it('runs each time that the page comes back, until it is stopped', () => {
    const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    Object.defineProperty(globalThis, 'document', { value: page, configurable: true });
    const show = (state: string) => {
      page.visibilityState = state;
      page.dispatchEvent(new Event('visibilitychange'));
    };
    let runs = 0;
    const stop = onVisible(() => (runs += 1));
    for (const state of ['hidden', 'visible', 'hidden', 'visible']) show(state);
    assert.equal(runs, 2);
    stop();
    show('visible');
    assert.equal(runs, 2);
  });

  it('does nothing in an app', () => {
    onVisible(() => assert.fail())();
  });
});
