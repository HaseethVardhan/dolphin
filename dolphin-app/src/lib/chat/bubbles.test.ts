/// <reference types="node" />

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { type Bubble, BubbleReader } from './bubbles';

const REPLY = `Here is a plan that keeps you on foot.

| Day | Morning |
| --- | --- |
| Thu | Alfama |

It comes to about €540 for both of you.

## What to pack

Light things:

- shoes
- a jacket

1. Book
2. Go

> Have fun

---

\`\`\`js
const days = 3;

run(days);
\`\`\`

Bye!`;

type Status = Parameters<BubbleReader['read']>[2];
const read = (text: string, cuts: number[] = [], status: Status = 'complete') =>
  new BubbleReader().read(text, cuts, status);
const outline = (bubbles: Bubble[]) => bubbles.map(({ kind, text }) => `${kind}: ${text}`);

describe('BubbleReader', () => {
  it('says each thing in its own bubble, and puts tables and code on cards', () => {
    assert.deepEqual(outline(read(REPLY)), [
      'words: Here is a plan that keeps you on foot.',
      'table: | Day | Morning |\n| --- | --- |\n| Thu | Alfama |',
      'words: It comes to about €540 for both of you.',
      'words: ## What to pack\n\nLight things:\n\n- shoes\n- a jacket\n\n1. Book\n2. Go\n\n> Have fun',
      'code: ```js\nconst days = 3;\n\nrun(days);\n```',
      'words: Bye!',
    ]);
  });

  it('starts a new bubble where Dolphin did something in between', () => {
    const text = 'Let me look.\n\n- It is 5.';
    assert.deepEqual(outline(read(text, [12])), ['words: Let me look.', 'words: - It is 5.']);
  });

  it('knows which bubble may still change', () => {
    const wholes = (bubbles: Bubble[]) => bubbles.map(({ isWhole }) => isWhole);
    assert.deepEqual(wholes(read('One.\n\nTwo', [], 'growing')), [true, false]);
    assert.deepEqual(wholes(read('One.\n\nTwo', [], 'complete')), [true, true]);
    // A tool is running, so nothing more comes before it.
    assert.deepEqual(wholes(read('One.', [4], 'growing')), [true]);
  });

  it('reads growing text as if it was read in one go', () => {
    for (const step of [1, 4, 33]) {
      const reader = new BubbleReader();
      for (let end = step; end < REPLY.length + step; end += step) {
        const text = REPLY.slice(0, end);
        assert.deepEqual(reader.read(text, [], 'growing'), read(text, [], 'growing'));
      }
    }
  });

  it('never changes a bubble that is whole', () => {
    const reader = new BubbleReader();
    let whole: Bubble[] = [];
    for (let end = 1; end <= REPLY.length; end += 1) {
      const bubbles = reader.read(REPLY.slice(0, end), [], 'growing');
      assert.deepEqual(outline(bubbles).slice(0, whole.length), outline(whole));
      whole = bubbles.filter(({ isWhole }) => isWhole);
    }
  });

  it('starts over when the text is another one', () => {
    const reader = new BubbleReader();
    reader.read('One.\n\nTwo.\n\nThree', [], 'growing');
    assert.deepEqual(outline(reader.read('Four', [], 'growing')), ['words: Four']);
    assert.deepEqual(reader.read('', [], 'growing'), []);
  });

  it('loses nothing when a line across or an address comes at the end', () => {
    const replies = [
      'First.\n\nSecond.\n\nThird.\n\n[^1]: Source text goes here',
      'First.\n\nSee [the docs][1].\n\n[1]: https://expo.dev/a/b/c',
      '| A | B |\n| --- | --- |\n| 1 | 2 |\n\n---\n\nAfter.',
      '```\ncode\n```\n\n---\n',
    ];
    for (const reply of replies) {
      for (const step of [1, 3, 5]) {
        const reader = new BubbleReader();
        for (let end = step; end < reply.length; end += step) {
          reader.read(reply.slice(0, end), [], 'growing');
        }
        assert.deepEqual(outline(reader.read(reply, [], 'complete')), outline(read(reply)), reply);
      }
    }
  });

  it('finds the address of a link in another bubble', () => {
    const text =
      'See the [docs][1], [Expo][] and [x].\n\nBye.\n\n[1]: https://a.dev\n[expo]: https://b.dev';
    assert.deepEqual(outline(read(text)), [
      'words: See the [docs](https://a.dev), [Expo](https://b.dev) and [x].',
      'words: Bye.',
    ]);
  });

  it('closes what was cut off, and shows no empty bubble', () => {
    const cut = (text: string) => outline(read(text, [], 'cut-off'));
    assert.deepEqual(cut('The time in **Tok'), ['words: The time in **Tok**']);
    assert.deepEqual(cut('Here it is.\n\n| City | Ti'), ['words: Here it is.']);
  });
});

describe('text that no person would write', () => {
  it('still becomes bubbles, whatever state the reply is in', () => {
    for (const text of [`${'>'.repeat(20_000)} a`, `${'- '.repeat(20_000)}a`, '**a '.repeat(5_000), '['.repeat(20_000)]) {
      for (const status of ['growing', 'cut-off', 'complete'] as const) {
        assert.ok(read(text, [], status).length > 0);
      }
    }
  });
});
