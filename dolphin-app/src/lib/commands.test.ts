import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { findCommands } from './commands';

const COMMANDS = [
  { label: 'Write to Dolphin', words: 'message chat' },
  { label: 'Go to Chat', words: 'messages' },
  { label: 'Go to Settings', words: 'account notifications' },
];
const found = (query: string) => findCommands(COMMANDS, query).map(({ label }) => label);

describe('commands', () => {
  it('shows all of them at first', () => assert.equal(found('  ').length, 3));
  it('puts what is called so before what is only about it', () =>
    assert.deepEqual(found('chat'), ['Go to Chat', 'Write to Dolphin']));
  it('finds one by what it is about, and by the start of a word', () => {
    assert.deepEqual(found('NOTIF'), ['Go to Settings']);
    assert.deepEqual(found('go set'), ['Go to Settings']);
  });
  it('finds nothing in the middle of a word', () => assert.deepEqual(found('ettings'), []));
});
