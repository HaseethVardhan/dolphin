/// <reference types="node" />

import assert from 'node:assert/strict';
import { it } from 'node:test';

import { adviceFor, refusalFrom, toChatError } from '@/lib/chat/errors';
import { resetTime } from '@/lib/limits';

const resetsAt = '2026-12-28T18:30:00.000Z';
const from = (status: number, body: object, retryAfter: string | null = null) =>
  refusalFrom(status, JSON.stringify(body), retryAfter);

it('says what is used up, and until when on the clock of this device', () => {
  const limit = { kind: 'replies', most: 100, used: 100, resetsAt };
  const { kind, words } = from(429, { statusCode: 429, code: 'limit_reached', message: 'In plain words', limit }, '3600');
  assert.equal(kind, 'limited');
  assert.equal(words?.title, 'That is all for today');
  assert.equal(
    words?.advice,
    `You have sent 100 messages. You can write again at ${resetTime(resetsAt)}. Your message is kept here.`,
  );

  const full = from(429, { code: 'limit_reached', limit: { kind: 'storage', most: 500, used: 500, resetsAt: null } });
  assert.equal(full.words?.advice, 'You have used all of your 500 MB. Delete old files under Settings.');
});

it('uses the words of the server for a limit that it does not know', () => {
  const limit = { kind: 'poems', most: 3, used: 3, resetsAt };
  assert.equal(from(429, { code: 'limit_reached', message: 'No more poems today.', limit }).words?.advice, 'No more poems today.');
});

it('says that Dolphin rests, and why', () => {
  const pause = (change: object) => from(503, { statusCode: 503, code: 'paused', message: 'x', reason: null, resetsAt: null, ...change });
  assert.equal(pause({}).kind, 'limited');
  assert.equal(pause({}).words?.advice, 'It will be back soon. Nothing is lost.');
  assert.equal(pause({ reason: 'We are fixing something.' }).words?.advice, 'We are fixing something.');
  assert.match(pause({ resetsAt }).words?.advice ?? '', /back at .*Nothing is lost/);
});

it('takes "not so fast" for something that passes', () => {
  const { kind, waitMs, words } = from(429, { statusCode: 429, message: 'ThrottlerException: Too Many Requests' }, '7');
  assert.deepEqual([kind, waitMs, words], ['unreachable', 7_000, null]);
  assert.equal(from(503, {}, '9999').waitMs, 60_000);
  assert.equal(from(503, {}, 'Wed, 21 Oct 2026 07:28:00 GMT').waitMs, 0);
});

it('tells the connection from our own trouble', () => {
  assert.match(adviceFor(from(502, {})), /not your connection/);
  assert.match(adviceFor(toChatError(new TypeError('Failed to fetch'))), /Check your connection/);
});
