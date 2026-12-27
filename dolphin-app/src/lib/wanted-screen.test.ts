/// <reference types="node" />

import assert from 'node:assert/strict';
import { it } from 'node:test';

import { screenIn } from '@/lib/wanted-screen';

it('leads only to screens of the app', () => {
  assert.equal(screenIn('/tasks'), '/tasks');
  assert.equal(screenIn('/connections?attempt=1'), '/connections?attempt=1');
  // The chat is where everyone lands.
  for (const address of [null, '', '/', '/chat', '/login', '//evil.example', 'https://evil.example/tasks', '/tasks/../evil', '/tasks@evil.example']) {
    assert.equal(screenIn(address), null, String(address));
  }
});
