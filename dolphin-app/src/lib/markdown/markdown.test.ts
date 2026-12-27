/// <reference types="node" />

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { lexer } from 'marked';

import { fitColumns, needOf } from './columns';
import { isRightToLeft, toPlainText } from './plain-text';
import { MarkdownReader } from './reader';
import { closeMarks } from './unfinished';

const REPLY = `## A plan for **Goa**

Three days is *enough*. Pack ~~heavy~~ light, and keep \`cash\` with you. 2 * 3 is 6, and snake_case stays.

- **Day 1:** the beach
- **Day 2:** a [spice farm](https://example.com/farm) and lunch
  - ask for *less* spice
- Day 3

1. Book the bus
2. Pay

> Go early.

| Place | Cost |
| --- | ---: |
| Baga | **₹500** |
| Old Goa | free |

\`\`\`ts
const days = 3; // **not bold**
\`\`\`

***Enjoy*** your trip!`;

describe('closeMarks', () => {
  it('finishes what is only half written', () => {
    const cases: [string, string][] = [
      ['It is **very', 'It is **very**'],
      ['It is **very ', 'It is **very**'],
      ['It is **very*', 'It is **very**'],
      ['It is **', 'It is '],
      ['It is *', 'It is '],
      ['an *old', 'an *old*'],
      ['**a *b', '**a *b***'],
      ['Use `npm', 'Use `npm`'],
      ['Use `', 'Use '],
      ['See [the farm', 'See the farm'],
      ['See [the farm](https://exam', 'See the farm'],
      ['See **[the farm](https://exam', 'See **the farm**'],
      ['One\n-', 'One'],
      ['- One\n- **', '- One'],
      ['- One\n- [', '- One'],
      ['- One\n- [x', '- One'],
      ['- One\n- [ ]', '- One'],
      ['One\n\n2.', 'One\n'],
      ['One\n\n##', 'One\n'],
      ['One\n\n| Place | Co', 'One\n'],
      ['One\n\n| Place | Cost |\n| ---', 'One\n'],
      ['```ts\nconst a = 1;\n``', '```ts\nconst a = 1;'],
    ];
    for (const [half, whole] of cases) assert.equal(closeMarks(half), whole, half);
  });

  it('leaves everything else alone', () => {
    for (const text of [
      'All **done** here.',
      '2 * 3 * 4',
      'snake_case_name',
      'The answer is 42',
      'It costs $5 [1] today',
      '```\n**code\nmore',
      '```\n**code\n```',
      '| A | B |\n| --- | --- |\n| 1 | 2',
      '- one\n- two',
      'a \\*star',
    ]) {
      assert.equal(closeMarks(text), text);
    }
  });

  it('never shows a mark while a reply is written', () => {
    const inCode = REPLY.indexOf('```');
    const afterCode = REPLY.lastIndexOf('```') + 3;
    for (let end = 1; end <= REPLY.length; end += 1) {
      if (end > inCode && end < afterCode) continue;
      const shown = toPlainText(closeMarks(REPLY.slice(0, end)))
        .replace('// **not bold**', '')
        .replace(/2 \*( 3)?/, '');
      assert.doesNotMatch(shown, /[*`~[\]|#]|\]\(/, JSON.stringify(REPLY.slice(0, end).slice(-40)));
    }
  });
});

describe('MarkdownReader', () => {
  const outline = (tokens: { type: string; raw: string }[]) =>
    tokens.filter(({ type }) => type !== 'space').map(({ type, raw }) => `${type}:${raw.trim()}`);

  it('reads growing text as if it was read in one go', () => {
    for (const step of [1, 3, 7, 40]) {
      const reader = new MarkdownReader();
      for (let end = step; end < REPLY.length; end += step) {
        const text = REPLY.slice(0, end);
        assert.deepEqual(
          outline(reader.read(text, false)),
          outline(lexer(closeMarks(text))),
          JSON.stringify(text.slice(-40)),
        );
      }
      assert.deepEqual(outline(reader.read(REPLY, false)), outline(lexer(REPLY)));
    }
  });

  it('keeps the blocks that are done, so they are not drawn again', () => {
    const reader = new MarkdownReader();
    const [first] = reader.read('One.\n\nTwo', false);
    assert.equal(reader.read('One.\n\nTwo and more', false)[0], first);
  });

  it('starts over when the text is another one', () => {
    const reader = new MarkdownReader();
    reader.read('One.\n\nTwo', false);
    assert.deepEqual(outline(reader.read('Three', false)), ['paragraph:Three']);
  });
});

describe('toPlainText', () => {
  it('keeps the shape and drops the marks', () => {
    assert.equal(
      toPlainText(REPLY),
      `A plan for Goa

Three days is enough. Pack heavy light, and keep cash with you. 2 * 3 is 6, and snake_case stays.

- Day 1: the beach
- Day 2: a spice farm (https://example.com/farm) and lunch
  - ask for less spice
- Day 3

1. Book the bus
2. Pay

Go early.

Place\tCost
Baga\t₹500
Old Goa\tfree

const days = 3; // **not bold**

Enjoy your trip!`,
    );
  });

  it('keeps ticks, and each row of a table on one line', () => {
    assert.equal(toPlainText('- [x] Sent\n- [ ] Booked'), '- [x] Sent\n- [ ] Booked');
    assert.equal(toPlainText('| A |\n| --- |\n| b<br>c |'), 'A\nb c');
  });

  it('does not repeat an address that is its own name', () => {
    assert.equal(toPlainText('See https://example.com now'), 'See https://example.com now');
  });
});

describe('isRightToLeft', () => {
  it('goes by the first letter', () => {
    for (const text of ['نعم', '1. **أولاً** in English', 'שלום']) assert.equal(isRightToLeft(text), true, text);
    for (const text of ['Yes', 'नमस्ते', 'In Urdu: جی ہاں', '12:30', '']) assert.equal(isRightToLeft(text), false, text);
  });
});

describe('fitColumns', () => {
  const needs = [
    needOf(['Day', 'Thu']),
    needOf(['Morning', 'Alfama and the castle']),
    needOf(['Evening', 'Dinner in Cais do Sodré']),
  ];
  const total = (widths: number[]) => widths.reduce((sum, width) => sum + width, 0);

  it('gives columns what they want when there is room', () => {
    assert.deepEqual(
      fitColumns(needs, 1_000),
      needs.map(({ wanted }) => wanted),
    );
  });

  it('makes long columns narrower to fit, and leaves short ones alone', () => {
    const widths = fitColumns(needs, 340);
    assert.ok(total(widths) <= 340 && total(widths) > 330);
    assert.equal(widths[0], needs[0].wanted);
  });

  it('never breaks a word, and does not squeeze a table that is scrolled anyway', () => {
    const widths = fitColumns(needs, 50);
    assert.ok(widths.every((width, index) => width >= needs[index].least));
    assert.equal(widths[1], 160);
  });
});
