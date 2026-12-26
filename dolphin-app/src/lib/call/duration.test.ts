import assert from 'node:assert/strict';
import { it } from 'node:test';

import { clockOf, durationOf } from '@/lib/call/duration';

it('counts like a phone', () => {
  assert.deepEqual([0, 7.9, 65, 3_750].map(clockOf), ['0:00', '0:07', '1:05', '1:02:30']);
});

it('says how long a call was', () => {
  assert.deepEqual([0, 45, 60, 252, 3_600, 3_725].map(durationOf), [
    '1 sec',
    '45 sec',
    '1 min',
    '4 min 12 sec',
    '1 hr',
    '1 hr 2 min',
  ]);
});
