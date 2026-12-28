/// <reference types="node" />

import assert from 'node:assert/strict';
import { it } from 'node:test';

import { nextToSay, type Said } from '@/lib/chat/announce';
import type { Approval, AssistantMessage, ChatMessage } from '@/lib/chat/types';

const reply = (id: string, change: Partial<AssistantMessage> = {}): AssistantMessage => ({
  id,
  role: 'assistant',
  status: 'finished',
  steps: [],
  text: id,
  failure: null,
  isRetrying: false,
  createdAt: '',
  ...change,
});
const ask = (id: string, title: string) => ({ id, status: 'pending', card: { title } }) as Approval;

/** What is said while the chat goes from one state to the next. */
function heard(...states: (ChatMessage[] | null)[]): string[] {
  let said: Said = { id: undefined, words: '' };
  const all: string[] = [];
  for (const messages of states) {
    const next = nextToSay(said, { isReady: messages !== null, messages: messages ?? [] }, false);
    if (next !== said && next.words) all.push(next.words);
    said = next;
  }
  return all;
}

it('says nothing about what was there when the chat opened', () => {
  assert.deepEqual(heard(null, [reply('old')], [reply('old')]), []);
});

it('reads a reply once it is done, also the first one of a new chat', () => {
  const working = reply('a', { status: 'working', text: '' });
  assert.deepEqual(heard(null, [], [working], [reply('a', { text: 'Take the **8:15** train.' })]), [
    'Dolphin: Take the 8:15 train.',
  ]);
});

it('reads one that comes by itself after another, and every question', () => {
  const asking = (...approvals: Approval[]) => reply('b', { status: 'waiting', approvals });
  assert.deepEqual(
    heard(
      null,
      [reply('a')],
      [reply('a'), reply('reminder', { text: 'Call the bank' })],
      [asking(ask('1', 'Send this mail?'), ask('2', 'Delete this event?'))],
      [asking(ask('2', 'Delete this event?'))],
      [reply('b', { status: 'failed' })],
    ),
    ['Dolphin: Call the bank', 'Dolphin asks: Send this mail?', 'Dolphin asks: Delete this event?', 'Dolphin could not reply'],
  );
});

it('is silent during a call, and does not catch up afterwards', () => {
  const before = { id: 'finished:a', words: '' };
  const chat = { isReady: true, messages: [reply('b')] };
  const during = nextToSay(before, chat, true);
  assert.equal(during.words, '');
  assert.equal(nextToSay(during, chat, false), during);
});

it('cuts a long reply', () => {
  const { words } = nextToSay({ id: null, words: '' }, { isReady: true, messages: [reply('a', { text: 'x '.repeat(500) })] }, false);
  assert.ok(words.length < 320);
});
