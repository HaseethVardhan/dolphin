/// <reference types="node" />

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { safeLink } from './links';

describe('safeLink', () => {
  it('opens only what is safe, however it is written', () => {
    for (const address of ['javascript:alert(1)', 'JavaScript:alert(1)', 'data:text/html,x', 'dolphin://chat', '/chat', 'intent://x']) {
      assert.equal(safeLink(address, 'here'), null);
    }
    assert.equal(safeLink('MAILTO:asha@example.com', 'Asha')?.href, 'mailto:asha@example.com');
    assert.equal(safeLink('HTTPS://example.com/A', 'here')?.href, 'https://example.com/A');
  });

  it('says where a link leads when its words say something else', () => {
    const cases: [words: string, address: string, leadsTo: string | null][] = [
      ['https://accounts.google.com', 'https://evil.example/login', 'evil.example'],
      ['mybank.com/login', 'https://mybank.com.evil.example/login', 'mybank.com.evil.example'],
      ['mybank.com', 'mailto:thief@evil.example', 'thief@evil.example'],
      ['help@mybank.com', 'mailto:thief@evil.example', 'thief@evil.example'],
      ['https://mybank.com@evil.example', 'https://mybank.com@evil.example', 'evil.example'],
      // The first letter is Cyrillic.
      ['аpple.com', 'https://xn--pple-43d.com', 'xn--pple-43d.com'],
      ['google.com', 'https://www.google.com/maps', null],
      ['www.google.com', 'https://google.com', null],
      ['https://example.com/a?b=c', 'https://example.com/a?b=c', null],
      ['the farm', 'https://example.com', null],
      ['invoice.pdf', 'https://drive.google.com/file/1', null],
      ['Next.js', 'https://nextjs.org', null],
      ['help@mybank.com', 'mailto:Help@mybank.com?subject=Card', null],
      ['+91 98765 43210', 'tel:+919876543210', null],
    ];
    for (const [words, address, leadsTo] of cases) {
      assert.equal(safeLink(address, words)?.leadsTo, leadsTo, words);
    }
  });

  it('names the site when the words are nothing but its long address', () => {
    const long = 'https://www.google.com/about/careers/applications/jobs/results/1099-software-engineering-intern';
    assert.equal(safeLink(long, long)?.site, 'google.com');
    assert.equal(safeLink(long, 'Google')?.site, null);
    assert.equal(safeLink('https://evil.example/x', 'https://mybank.com/x')?.site, null);
    assert.equal(safeLink('mailto:asha@example.com', 'asha@example.com')?.site, null);
  });
});
