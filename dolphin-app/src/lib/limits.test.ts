/// <reference types="node" />

import assert from 'node:assert/strict';
import { it } from 'node:test';

import { adviceFor, refusalFrom, toChatError } from '@/lib/chat/errors';
import { resetTime } from '@/lib/limits';

const resetsAt = '2026-12-28T18:30:00.000Z';
const from = (status: number, body: object, retryAfter: string | null = null) =>
  refusalFrom(status, JSON.stringify(body), retryAfter);

it('says what is used up, and until when on the clock of this device', () => {
  const limit = { kind: 'files', most: 30, used: 30, resetsAt };
  const { kind, words } = from(429, { statusCode: 429, code: 'limit_reached', message: 'In plain words', limit }, '3600');
  assert.equal(kind, 'limited');
  assert.equal(words?.title, 'That is enough files for today');
  assert.equal(
    words?.advice,
    `You have sent 30. You can send more at ${resetTime(resetsAt)}.`,
  );

  const full = from(429, { code: 'limit_reached', limit: { kind: 'storage', most: 500, used: 500, resetsAt: null } });
  assert.equal(full.words?.advice, 'You have used all of your 500 MB. Delete old files under Settings.');
});

it('uses the words of the server for a limit that it does not know', () => {
  const limit = { kind: 'poems', most: 3, used: 3, resetsAt };
  assert.equal(from(429, { code: 'limit_reached', message: 'No more poems today.', limit }).words?.advice, 'No more poems today.');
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
