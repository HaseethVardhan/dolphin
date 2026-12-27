import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { isPressed, type Keys, keysLabel } from './shortcuts';

const press = (key: string, more: Partial<Keys> = {}): Keys => ({
  key,
  code: '',
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...more,
});

describe('shortcuts', () => {
  it('takes Command on a Mac and Control elsewhere, and not the other one', () => {
    assert.equal(isPressed('mod+k', press('k', { metaKey: true }), true), true);
    assert.equal(isPressed('mod+k', press('k', { ctrlKey: true }), false), true);
    // On a Mac this deletes to the end of the line.
    assert.equal(isPressed('mod+k', press('k', { ctrlKey: true }), true), false);
    assert.equal(isPressed('mod+k', press('k', { metaKey: true }), false), false);
  });

  it('leaves typing and other shortcuts alone', () => {
    assert.equal(isPressed('mod+k', press('k'), true), false);
    assert.equal(isPressed('mod+k', press('K', { metaKey: true, shiftKey: true }), true), false);
    // AltGr on Windows is Control and Alt, and types letters.
    assert.equal(isPressed('mod+k', press('k', { ctrlKey: true, altKey: true }), false), false);
    assert.equal(isPressed('escape', press('Escape', { metaKey: true }), true), false);
    assert.equal(isPressed('escape', press('Escape'), true), true);
  });

  it('works with caps lock, and with keyboards that have other letters', () => {
    assert.equal(isPressed('mod+k', press('K', { metaKey: true }), true), true);
    assert.equal(isPressed('mod+k', press('क', { ctrlKey: true, code: 'KeyK' }), false), true);
    assert.equal(isPressed('mod+k', press('л', { ctrlKey: true, code: 'KeyK' }), false), true);
    assert.equal(isPressed('mod+\\', press('#', { ctrlKey: true, code: 'Backslash' }), false), true);
    // On a Dvorak keyboard this key is a T, which opens a tab.
    assert.equal(isPressed('mod+k', press('t', { ctrlKey: true, code: 'KeyK' }), false), false);
  });

  it('writes them as they are on the keys', () => {
    assert.deepEqual(
      ['mod+k', 'mod+enter', 'escape'].flatMap((keys) => [keysLabel(keys, true), keysLabel(keys, false)]),
      ['⌘K', 'Ctrl K', '⌘↵', 'Ctrl ↵', 'Esc', 'Esc'],
    );
  });
});
