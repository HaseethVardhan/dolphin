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

it('says when a reminder comes, with the year when it is another one', () => {
  const reminder = { triggerType: 'time', repeatRule: null } as ReminderInfo;
  const year = new Date().getFullYear();
  const dueIn = (due: number) =>
    describeWhen({ data: {}, reminder: { ...reminder, dueAt: new Date(due, 5, 15, 9).toISOString() } });
  assert.ok(!dueIn(year).includes(String(year)));
  assert.ok(dueIn(year + 1).includes(String(year + 1)));
  assert.equal(
    describeWhen({ data: { trigger: 'travel' }, reminder: { ...reminder, triggerType: 'topic' } }),
    'When travel comes up',
  );
});
