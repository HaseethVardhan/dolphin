import assert from 'node:assert/strict';
import { test } from 'node:test';

import { EXAMPLES } from '@/components/landing/examples';
import { exampleAt, momentsOf } from '@/components/landing/use-example';

for (const example of EXAMPLES) {
  test(`${example.app}: nothing is sent or changed before a yes`, () => {
    const moments = momentsOf(example);
    const asks = moments.indexOf('ask');
    const last = example.steps[example.steps.length - 1];

    for (let at = 0; at < asks; at++) {
      const { message, question } = exampleAt(example, at);
      assert.equal(question, null);
      assert.ok(message.steps.every(({ tool }) => tool !== last.tool));
    }
    const { message, question } = exampleAt(example, asks);
    assert.equal(question?.approval.card?.title, example.card.title);
    assert.equal(message.steps.at(-1)?.status, 'waiting');
    assert.equal(message.text, '');
  });

  test(`${example.app}: in the end it is done, and was approved`, () => {
    const { message, question } = exampleAt(example, momentsOf(example).length - 1);
    assert.equal(question, null);
    assert.equal(message.text, example.answer);
    assert.deepEqual(message.steps.map(({ status }) => status), example.steps.map(() => 'done'));
    assert.deepEqual(message.approvals?.map(({ status, outcome }) => [status, outcome]), [['approved', 'done']]);
  });
}
