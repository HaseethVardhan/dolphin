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
  const { forgetAllKept, keepDraft, keeperOf, readDraft } = await import('@/lib/chat/kept');
  keepDraft('asha', 'आज का plan');
  keeperOf('asha').keep(unsent('b', '2026-12-27T10:01:00.000Z'));
  keeperOf('asha').keep(unsent('a', '2026-12-27T10:00:00.000Z'));
  assert.equal(readDraft('asha'), 'आज का plan');
  assert.deepEqual(keeperOf('asha').read().map(({ message }) => message.id), ['a', 'b']);
  assert.equal(readDraft('ravi'), '');
  assert.deepEqual(keeperOf('ravi').read(), []);

  keeperOf('asha').forget('a');
  assert.equal(keeperOf('asha').read().length, 1);
  forgetAllKept();
  assert.equal(readDraft('asha'), '');
  assert.equal(phone.files.size, 0);
});

it('forgets what is empty, broken or a week old', async (t) => {
  const { keepDraft, readDraft } = await import('@/lib/chat/kept');
  keepDraft('asha', 'Hello');
  keepDraft('asha', '  ');
  assert.equal(phone.files.size, 0);

  keepDraft('asha', 'Hello');
  const [name] = phone.files.keys();
  phone.files.set(name, '{"text":"Hel');
  assert.equal(readDraft('asha'), '');

  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  keepDraft('asha', 'Hello');
  t.mock.timers.setTime(Date.now() + 8 * 24 * 60 * 60_000);
  assert.equal(readDraft('asha'), '');
});
