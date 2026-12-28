import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { type Flow, flowOn, startFlow } from '@/lib/dictation/flow';

const shown = ({ settled, words }: Flow) => settled + words.map(({ space, text }) => space + text).join('');
const keys = ({ words }: Flow) => words.map(({ key }) => key);

describe('the flow of spoken words', () => {
  it('lets words in one after another, and leaves those that were there alone', () => {
    const one = flowOn(startFlow(''), '', "um, let's meet");
    assert.deepEqual(one.words.map(({ text, enters, waitMs }) => [text, enters, waitMs]), [
      ['um,', 'flow', 0],
      ["let's", 'flow', 38],
      ['meet', 'flow', 76],
    ]);
    const two = flowOn(one, '', "um, let's meet on Tuesday");
    assert.deepEqual(keys(two), [0, 1, 2, 3, 4]);
    assert.deepEqual(two.words.slice(0, 3), one.words);
    assert.deepEqual(two.words.slice(3).map(({ waitMs }) => waitMs), [0, 38]);
    assert.equal(flowOn(two, '', "um, let's meet on Tuesday"), two, 'nothing new changes nothing');
  });

  it('takes a word that was there only by half, or is written otherwise, for the same', () => {
    const one = flowOn(startFlow(''), '', 'kal sha');
    const two = flowOn(one, '', 'Kal shaam, ko');
    assert.deepEqual(keys(two), [0, 1, 2]);
    assert.equal(shown(two), 'Kal shaam, ko');
    // One letter says too little.
    assert.deepEqual(keys(flowOn(flowOn(startFlow(''), '', 'a'), '', 'apple')), [1]);
  });

  it('keeps what stays when a sentence is put right, so that it can move to its new place', () => {
    const said = flowOn(startFlow(''), '', "um, let's meet on Tuesday no sorry Wednesday at the office");
    const right = flowOn(said, "Let's meet on Wednesday at the office.", '');
    assert.equal(shown(right), "Let's meet on Wednesday at the office.");
    assert.deepEqual(keys(right), [1, 2, 3, 7, 8, 9, 10]);
    assert.ok(right.words.every(({ isFinished }) => isFinished));
  });

  it('changes all of it at once when the letters are others', () => {
    const said = flowOn(startFlow(''), '', 'kal shaam ko milte');
    const right = flowOn(said, 'कल शाम को मिलते हैं।', '');
    assert.deepEqual(right.words.map(({ enters, waitMs }) => [enters, waitMs]), [
      ['change', 0], ['change', 0], ['change', 0], ['change', 0], ['flow', 0],
    ]);
  });

  it('puts away older sentences, and shows the text exactly as it is', () => {
    let flow = startFlow('Hi Priya,\n');
    const steps: [string, string][] = [
      ['Hi Priya,\n', 'one two'],
      ['Hi Priya,\nOne two.', ''],
      ['Hi Priya,\nOne two.', ' three'],
      ['Hi Priya,\nOne two. Three.', ' four'],
      ['Hi Priya,\nOne two. Three. Four.', ''],
    ];
    steps.forEach(([finished, pending]) => {
      flow = flowOn(flow, finished, pending);
      assert.equal(shown(flow), finished + pending);
    });
    assert.equal(flow.settled, 'Hi Priya,\nOne two. Three.');
    assert.deepEqual(flow.words.map(({ text }) => text), ['Four.']);
  });

  it('leaves what is finished as it is when more comes behind it', () => {
    const one = flowOn(flowOn(startFlow(''), '', 'one'), 'One.', '');
    const two = flowOn(one, 'One.', ' two');
    assert.deepEqual(two.words.map(({ key, isFinished }) => [key, isFinished]), [[0, true], [1, false]]);
  });

  it('begins anew when what was there before is something else, and lets nobody wait', () => {
    const flow = flowOn(flowOn(startFlow('A'), 'A', ' b'), 'Something else', ' b');
    assert.deepEqual([flow.settled, shown(flow)], ['Something else', 'Something else b']);
    const many = flowOn(startFlow(''), '', 'word '.repeat(60));
    assert.equal(Math.max(...many.words.map(({ waitMs }) => waitMs)), 230);
  });
});
