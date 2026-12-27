/// <reference types="node" />

import assert from 'node:assert/strict';
import { it } from 'node:test';

import { latestReplyOf, mergePage } from '@/lib/chat/changes';
import type { AssistantMessage, ChatMessage } from '@/lib/chat/types';

const message = (id: number): ChatMessage => ({ id: `m${id}`, role: 'user', text: String(id), createdAt: '' });
const idsOf = (messages: ChatMessage[]) => messages.map(({ id }) => id);

it('loses nothing when a message from further up has moved to the end', () => {
  const all = Array.from({ length: 120 }, (_, index) => message(index + 1));
  const page = { messages: [...all.slice(71), message(60)], nextBefore: 1 };
  const { messages, nextBefore } = mergePage({ messages: all, nextBefore: null }, page);
  assert.equal(new Set(idsOf(messages)).size, 120);
  assert.equal(messages.length, 120);
  assert.equal(messages.at(-1)?.id, 'm60');
  assert.equal(nextBefore, null);
});

it('starts over with the new page when there is a gap before it', () => {
  const page = { messages: [message(9)], nextBefore: 9 };
  assert.equal(mergePage({ messages: [message(1)], nextBefore: null }, page), page);
});

it('lets a reply that failed go on after a reminder, and nothing else that was before it', () => {
  const reply = (id: string, change: Partial<AssistantMessage>): AssistantMessage => ({
    id, role: 'assistant', status: 'finished', steps: [], text: '', failure: null, isRetrying: false, createdAt: '', ...change,
  });
  const reminder = reply('reminder', { cameByItself: true });
  const latest = (...messages: ChatMessage[]) => latestReplyOf(messages)?.id;
  assert.equal(latest(message(1), reply('failed', { status: 'failed' }), reminder), 'failed');
  assert.equal(latest(message(1), reply('done', {}), reminder), 'reminder');
  assert.equal(latest(message(1), reply('failed', { status: 'failed' }), message(2)), undefined);
  assert.equal(latest(message(1), reply('failed', { status: 'failed' }), { ...message(2), delivery: 'failed' } as ChatMessage), 'failed');
  assert.equal(latest(reminder), 'reminder');
});
