/// <reference types="node" />

import assert from 'node:assert/strict';
import { beforeEach, it } from 'node:test';

import type { Unsent } from '@/lib/chat/changes';
import { phone } from '@/testing/native';

const unsent = (id: string, createdAt: string): Unsent => ({
  message: { id, role: 'user', text: id, createdAt, delivery: 'sending' },
  reply: { id: `${id}-reply`, role: 'assistant', status: 'working', steps: [], text: '', failure: null, isRetrying: false, createdAt },
  isAgain: false,
});

beforeEach(() => phone.files.clear());

it('keeps for each user what they have typed, and nothing after they sign out', async () => {
  const { draftOf, forgetAllKept, keeperOf } = await import('@/lib/chat/kept');
  draftOf('asha').keep('आज का plan');
  keeperOf('asha').keep(unsent('b', '2026-12-27T10:01:00.000Z'));
  keeperOf('asha').keep(unsent('a', '2026-12-27T10:00:00.000Z'));
  assert.equal(draftOf('asha').text, 'आज का plan');
  assert.deepEqual(keeperOf('asha').read().map(({ message }) => message.id), ['a', 'b']);
  assert.equal(draftOf('ravi').text, '');
  assert.deepEqual(keeperOf('ravi').read(), []);

  keeperOf('asha').forget('a');
  assert.equal(keeperOf('asha').read().length, 1);
  forgetAllKept();
  assert.equal(draftOf('asha').text, '');
  assert.equal(phone.files.size, 0);
});

it('forgets what is empty, broken or a week old', async (t) => {
  const { draftOf } = await import('@/lib/chat/kept');
  const draft = draftOf('asha');
  draft.keep('Hello');
  draft.keep('  ');
  assert.equal(phone.files.size, 0);

  draftOf('asha').keep('Hello');
  const [name] = phone.files.keys();
  phone.files.set(name, '{"text":"Hel');
  assert.equal(draftOf('asha').text, '');

  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  draftOf('asha').keep('Hello');
  t.mock.timers.setTime(Date.now() + 8 * 24 * 60 * 60_000);
  assert.equal(draftOf('asha').text, '');
});

it('leaves the draft of another tab alone', async () => {
  const { draftOf } = await import('@/lib/chat/kept');
  const [first, second] = [draftOf('asha'), draftOf('asha')];
  second.keep('Typed in the second');
  // The first tab is left, and nothing was typed there.
  first.keep('');
  assert.equal(draftOf('asha').text, 'Typed in the second');
});
