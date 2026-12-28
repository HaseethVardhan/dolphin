import assert from 'node:assert/strict';
import { it } from 'node:test';

import type { ReminderInfo } from '@/lib/memory/api';
import { describeRepeat, describeWhen } from '@/lib/memory/repeat';

it('says in words how a reminder repeats', () => {
  assert.equal(describeRepeat('FREQ=DAILY'), 'Repeats every day');
  assert.equal(describeRepeat('RRULE:FREQ=WEEKLY;BYDAY=MO,WE'), 'Repeats every week on Mon, Wed');
  assert.equal(describeRepeat('FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=5'), 'Repeats every 2 months');
  assert.equal(describeRepeat('FREQ=MINUTELY;INTERVAL=30'), 'Repeats');
});

const NOW = new Date(2026, 11, 28, 10);
const pending = { triggerType: 'time', repeatRule: null, status: 'pending' } as ReminderInfo;
const whenOf = (due: Date, more: Partial<ReminderInfo> = {}) =>
  describeWhen({ data: {}, reminder: { ...pending, dueAt: due.toISOString(), ...more } }, NOW);

it('says when a reminder comes, with the year when it is another one', () => {
  assert.ok(!whenOf(new Date(2026, 5, 15, 9)).includes('2026'));
  assert.ok(whenOf(new Date(2028, 5, 15, 9)).includes('2028'));
  assert.equal(
    describeWhen({ data: { trigger: 'travel' }, reminder: { ...pending, triggerType: 'topic' } }),
    'When travel comes up',
  );
});

it('calls today and tomorrow by their names, by the days of this device', () => {
  assert.match(whenOf(new Date(2026, 11, 28, 23, 59)), /^Today, /);
  assert.match(whenOf(new Date(2026, 11, 29, 0, 1)), /^Tomorrow, /);
  assert.match(whenOf(new Date(2026, 11, 27, 23, 59)), /^Yesterday, /);
  assert.match(whenOf(new Date(2026, 11, 30, 9)), /30/);
  assert.match(whenOf(new Date(2026, 11, 29, 9), { repeatRule: 'FREQ=DAILY' }), /^Tomorrow, .* · Repeats every day$/);
});

it('does not say that something comes when it is over', () => {
  const due = new Date(2026, 11, 28, 9);
  assert.match(whenOf(due, { status: 'done' }), /^Was due today, /);
  assert.match(whenOf(due, { status: 'cancelled', repeatRule: 'FREQ=DAILY' }), /^Was planned for today, [^·]*$/);
  assert.match(whenOf(new Date(2026, 11, 3, 9), { status: 'done' }), /^Was due .*3/);
});
