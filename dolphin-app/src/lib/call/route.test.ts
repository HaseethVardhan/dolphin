import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { routeFor } from '@/lib/call/route';

const [ear, loud, wired, usb, music, wireless] = [
  'Built-in Earpiece',
  'Built-in Speaker',
  'Wired Headset',
  'USB Headset',
  'Bluetooth A2DP',
  'Bluetooth SCO',
].map((category) => ({ category }));

describe('routeFor', () => {
  it('takes the loudspeaker in place of the one at the ear, once', () => {
    assert.equal(routeFor([ear, loud], ear), 'speaker');
    assert.equal(routeFor([ear, loud], null), 'speaker');
    assert.equal(routeFor([ear, loud], loud), null);
    // A speaker for music cannot be used for a call.
    assert.equal(routeFor([ear, loud, music], ear), 'speaker');
  });

  it('gives way to a headset', () => {
    assert.equal(routeFor([ear, loud, wired], loud), 'systemDefault');
    assert.equal(routeFor([ear, loud, usb], usb), null);
    assert.equal(routeFor([ear, loud, music, wireless], loud), null);
  });

  it('comes back to the loudspeaker when the headset is gone', () => {
    assert.equal(routeFor([ear, loud], ear), 'speaker');
  });

  it('asks for nothing where there is no loudspeaker', () => {
    assert.equal(routeFor([usb], null), null);
    assert.equal(routeFor([], null), null);
  });
});
